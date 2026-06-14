import React, { createContext, useContext, useMemo, useState, useEffect, useCallback } from 'react';
import useLocalStorage from '../hooks/useLocalStorage';
import keycloak, { getRoles } from '../auth/keycloak';
import toast from 'react-hot-toast';
import * as cartApi from '../api/cart';
import * as ordersApi from '../api/orders';
import * as productsApi from '../api/products';

export const AppContext = createContext();

const CATEGORY_NAME_TO_ID = { Earrings: 1, Rings: 2, Necklaces: 3, Bracelets: 4 };

// converts frontend form values into the payload shape expected by the api gateway
const toApiPayload = (formValues) => ({
  name: formValues.name,
  sku: formValues.id,
  price: Number(formValues.price),
  category_id: CATEGORY_NAME_TO_ID[formValues.category] || 1,
  long_description: formValues.description,
  specs: formValues.specs || {},
  variants: formValues.variants || [],
  aboutMaterials: formValues.aboutMaterials || {},
  gallery: formValues.gallery || [],
});

// helper to calculate total value of items in the cart
const calculateCartTotal = (currentCart, products) => {
  return currentCart.reduce((total, item) => {
    // safely match string or number IDs using ==
    const product = products.find(p => p.id == item.productId);
    if (!product) return total;

    // safe check for variants using optional chaining
    const variant = product.variants?.find(v => v.id === item.variantId);

    // force numerical types to prevent string concatenation bugs
    const basePrice = Number(product.price) || 0;
    const adjustment = variant ? Number(variant.priceAdjustment) : 0;

    return total + ((basePrice + adjustment) * item.quantity);
  }, 0);
};

const defaultProfile = {
  name: '', surname: '', email: '', phone: '',
  address: '', house_number: '', flat_number: '',
  postalCode: '', city: '', country: '',
};

export const AppProvider = ({ children }) => {
  // products fetched from the backend on mount
  const [products, setProducts] = useState([]);

  // cart persisted to localStorage so it survives page refresh
  // server sync still runs after every change to keep backend in sync
  const [cart, setCart] = useLocalStorage('cart', []);

  const [discount, setDiscount] = useLocalStorage('discount', { code: '', percentage: 0 });

  // orders saved locally for the dashboard after each successful checkout
  const [orders, setOrders] = useLocalStorage('orders', []);

  const [user, setUser] = useState(null);
  // realm roles read from the keycloak access token; drives all role-based ui decisions
  const [roles, setRoles] = useState([]);
  const [profile, setProfileState] = useState(defaultProfile);

  // returns the authenticated userId (keycloak subject) or a persistent guest uuid for anonymous carts
  const getUserId = useCallback(() => {
    if (keycloak.authenticated && keycloak.subject) return keycloak.subject;
    let guestId = localStorage.getItem('guestUserId');
    if (!guestId) {
      // crypto.randomUUID is available in all modern browsers
      guestId = `guest-${crypto.randomUUID()}`;
      localStorage.setItem('guestUserId', guestId);
    }
    return guestId;
  }, []);

  // re-fetches the full product list from the api gateway and updates local state
  // sorts by id so position in the list is stable and does not change after edits
  const refreshProducts = useCallback(async () => {
    try {
      const response = await productsApi.getProducts();
      const sorted = [...response.data].sort((a, b) => a.id - b.id);
      setProducts(sorted);
    } catch (error) {
      console.error('failed to fetch products', error);
    }
  }, []);

  // fetch all products from the api gateway on mount
  useEffect(() => {
    refreshProducts();
  }, [refreshProducts]);

  // initialize authentication state from the keycloak token (set during keycloak.init in main.jsx)
  useEffect(() => {
    if (!keycloak.authenticated) return;
    const t = keycloak.tokenParsed || {};
    // identity (id, email, name) comes straight from the signed token - never from local storage
    const u = {
      userId: keycloak.subject,
      email: t.email || '',
      name: t.given_name || '',
      surname: t.family_name || '',
      roles: getRoles(),
    };
    setUser(u);
    setRoles(getRoles());
    // shipping/contact details are app data, stored locally per user; identity still comes from the token
    const saved = JSON.parse(localStorage.getItem(`profile-${keycloak.subject}`) || '{}');
    setProfileState({ ...defaultProfile, name: u.name, surname: u.surname, email: u.email, ...saved });
  }, []);

  // admin sees the full panel; manager is also staff (catalog/moderation) so shares the staff layout
  const isAdmin = roles.includes('admin');
  const isStaff = roles.includes('admin') || roles.includes('manager');

  const cartTotal = useMemo(() => calculateCartTotal(cart, products), [cart, products]);
  const discountValue = useMemo(() => cartTotal * discount.percentage, [cartTotal, discount]);

  // build the items payload expected by the backend from the current cart
  const buildCartItems = useCallback((cartItems) => {
    return cartItems.map(item => {
      const product = products.find(p => p.id == item.productId);
      const variant = product?.variants?.find(v => v.id === item.variantId);
      // sum base price and variant adjustment for each line
      const price = (Number(product?.price) || 0) + (Number(variant?.priceAdjustment) || 0);
      // reconstruct the inventory variant sku so checkout deducts from the correct variant row
      const sku = product?.sku && item.variantId
        ? `${product.sku}__${item.variantId}`
        : null;
      return { productId: item.productId, quantity: item.quantity, price, sku };
    });
  }, [products]);

  // update local cart state then push the full state to the server
  const syncCartWithServer = useCallback(async (newCart) => {
    // update UI immediately (optimistic update)
    setCart(newCart);
    try {
      const items = buildCartItems(newCart);
      const userId = getUserId();
      await cartApi.syncCart(userId, items);
    } catch (error) {
      console.error('failed to sync cart with server', error);
    }
  }, [buildCartItems, getUserId]);

  // add a product variant to the cart, merging quantity if already present
  // best available stock figure for a product variant: the variant's own stock when known,
  // otherwise the product's aggregate stock. used to stop the cart from exceeding what the
  // backend can actually fulfil (which would otherwise only fail late, with a 409 at checkout).
  const availableStock = useCallback((productId, variantId) => {
    const product = products.find(p => p.id == productId);
    if (!product) return Infinity;
    const variant = product.variants?.find(v => v.id === variantId);
    const v = Number(variant?.stock);
    if (Number.isFinite(v) && v >= 0) return v;
    const p = Number(product.stock);
    return Number.isFinite(p) && p >= 0 ? p : Infinity;
  }, [products]);

  // returns true when the item was added, false when it was blocked (so the caller knows
  // whether to show the "added to cart" confirmation).
  const addToCart = useCallback((productId, variantId, quantity = 1, size = null) => {
    // separation of duties: staff (admin/manager) accounts can browse the store but are not
    // customers, so they cannot place orders. the backend enforces this too (403 on cart/checkout).
    if (isStaff) {
      toast.error('Staff accounts cannot place orders - use a customer account to shop');
      return false;
    }
    // stock guard: never let the quantity of a variant in the cart exceed its available stock,
    // so the customer gets a clear message here instead of a confusing payment error at checkout.
    const limit = availableStock(productId, variantId);
    const inCart = cart
      .filter(item => item.productId === productId && item.variantId === variantId)
      .reduce((sum, item) => sum + item.quantity, 0);
    if (inCart + quantity > limit) {
      const remaining = Math.max(0, limit - inCart);
      toast.error(remaining > 0
        ? `Only ${remaining} more of this item are in stock`
        : 'This item is out of stock');
      return false;
    }
    const idx = cart.findIndex(
      item => item.productId === productId && item.variantId === variantId && item.size === size
    );
    let newCart;
    if (idx > -1) {
      newCart = [...cart];
      newCart[idx].quantity += quantity;
    } else {
      newCart = [...cart, { productId, variantId, quantity, size }];
    }
    syncCartWithServer(newCart);
    return true;
  }, [cart, syncCartWithServer, isStaff, availableStock]);

  const removeFromCart = useCallback((productId, variantId, size = null) => {
    const newCart = cart.filter(
      item => !(item.productId === productId && item.variantId === variantId && item.size === size)
    );
    syncCartWithServer(newCart);
  }, [cart, syncCartWithServer]);

  const updateQuantity = useCallback((productId, variantId, newQuantity, size = null) => {
    if (newQuantity <= 0) return removeFromCart(productId, variantId, size);
    // stock guard: cap the new quantity so this variant (summed across sizes) never exceeds stock.
    const limit = availableStock(productId, variantId);
    const otherSizesQty = cart
      .filter(item => item.productId === productId && item.variantId === variantId && item.size !== size)
      .reduce((sum, item) => sum + item.quantity, 0);
    let qty = newQuantity;
    if (otherSizesQty + qty > limit) {
      qty = Math.max(1, limit - otherSizesQty);
      toast.error(`Only ${limit} of this item are in stock`);
    }
    const newCart = cart.map(item =>
      (item.productId === productId && item.variantId === variantId && item.size === size)
        ? { ...item, quantity: qty }
        : item
    );
    syncCartWithServer(newCart);
  }, [cart, removeFromCart, syncCartWithServer, availableStock]);

  const applyDiscount = useCallback((code) => {
    if (code === 'AURA20') {
      setDiscount({ code: 'AURA20', percentage: 0.20 });
      return true;
    }
    return false;
  }, [setDiscount]);

  const resetDiscount = useCallback(() => setDiscount({ code: '', percentage: 0 }), [setDiscount]);

  // send checkout to the real backend, then save the order locally for the dashboard
  const placeOrder = useCallback(async (orderData) => {
    const userId = getUserId();
    const items = buildCartItems(cart);

    // throws on network error or validation failure — caller must catch
    const response = await ordersApi.checkout(userId, items);
    const { orderId } = response.data;

    // persist order locally so the admin dashboard can display it without extra calls
    const newOrder = {
      id: orderId,
      date: new Date().toISOString(),
      items: cart,
      total: cartTotal - discountValue,
      details: orderData,
      status: 'Completed',
    };
    setOrders(prev => [newOrder, ...prev]);

    // clear the server-side cart after successful checkout
    await syncCartWithServer([]);
    resetDiscount();

    return orderId;
  }, [cart, cartTotal, discountValue, getUserId, buildCartItems, syncCartWithServer, resetDiscount, setOrders]);

  const removeOrder = useCallback((id) => setOrders(prev => prev.filter(o => o.id !== id)), [setOrders]);

  // login/register redirect the browser to keycloak's hosted pages (authorization code + pkce).
  // the spa never sees the password - keycloak handles credentials and sends back a token.
  const login = useCallback(() => keycloak.login(), []);
  const register = useCallback(() => keycloak.register(), []);

  const logout = useCallback(() => {
    // clear the server cart tied to this user, then end the keycloak session and return home
    cartApi.syncCart(getUserId(), []).catch(() => {});
    keycloak.logout({ redirectUri: window.location.origin });
  }, [getUserId]);

  // shipping/contact details are app-local; persist them per user so they survive a refresh.
  // identity fields (email/name) stay sourced from the token and are not editable here.
  const updateProfile = useCallback((updatedData) => {
    setProfileState(prev => {
      const next = { ...prev, ...updatedData };
      if (keycloak.subject) localStorage.setItem(`profile-${keycloak.subject}`, JSON.stringify(next));
      return next;
    });
  }, []);

  // creates a new product via the backend saga then refreshes the product list
  const addProduct = useCallback(async (newProduct) => {
    await productsApi.createProduct(toApiPayload(newProduct));
    await refreshProducts();
  }, [refreshProducts]);

  // updates an existing product via the backend saga then refreshes the product list
  // expects updatedProduct._id to be the numeric postgres id of the product
  const updateProduct = useCallback(async (updatedProduct) => {
    await productsApi.updateProduct(updatedProduct._id, toApiPayload(updatedProduct));
    await refreshProducts();
  }, [refreshProducts]);

  // delete product from the backend then remove it from local state
  const deleteProduct = useCallback(async (id) => {
    await productsApi.deleteProduct(id);
    setProducts(prev => prev.filter(p => p.id !== id));
  }, []);

  const resetAppData = useCallback(() => {
    localStorage.removeItem('orders');
    localStorage.removeItem('discount');
    syncCartWithServer([]);
    window.location.reload();
  }, [syncCartWithServer]);

  const contextValue = {
    products, setProducts,
    cart, addToCart, removeFromCart, updateQuantity, cartTotal,
    discount, applyDiscount, discountValue, cartTotalAfterDiscount: cartTotal - discountValue,
    isAdmin, isStaff, roles,
    orders, placeOrder, removeOrder,
    login, logout, register, user,
    profile, updateProfile,
    addProduct, updateProduct, deleteProduct, refreshProducts,
    resetAppData,
    getUserId,
  };

  return (
    <AppContext.Provider value={contextValue}>
      {children}
    </AppContext.Provider>
  );
};

export const useAppContext = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useAppContext must be used within an AppProvider');
  return context;
};
