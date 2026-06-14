import React, { useState, useEffect } from 'react';
import { useAppContext } from '../context/AppContext';
import ProductForm from '../components/admin/ProductForm';
import * as productsApi from '../api/products';
import { confirmDialog } from '../components/ConfirmDialog';
import usePagination from '../hooks/usePagination';
import Pagination from '../components/Pagination';
import toast from 'react-hot-toast';
import '../styles/pages/_productManagement.scss';

const VIEW = {
    LIST: 'LIST',
    CREATE: 'CREATE',
    EDIT: 'EDIT'
};

// maps numeric category id from backend to display name for the form
const CATEGORY_ID_TO_NAME = { 1: 'Rings', 2: 'Earrings', 3: 'Necklaces', 4: 'Bracelets' };

const ProductManagementPage = () => {
    const { products, deleteProduct } = useAppContext();
    const [currentView, setCurrentView] = useState(VIEW.LIST);
    const [selectedProduct, setSelectedProduct] = useState(null);

    const pagination = usePagination(products, 10, { paramName: 'adminPage' });

    useEffect(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, [currentView]);

    // switch to create product view
    const handleCreateClick = () => setCurrentView(VIEW.CREATE);

    // return to product list and clear selected product
    const handleBackToList = () => {
        setCurrentView(VIEW.LIST);
        setSelectedProduct(null);
    };

    // map backend product shape to form initialData shape and switch to edit view.
    // fetch the product detail first so the editor is pre-filled with live per-variant stock
    // (the source of truth in inventory), not the catalog's static seed value.
    const handleEditClick = async (product) => {
        let detail = product;
        try {
            const { data } = await productsApi.getProductById(product.id);
            if (data) detail = data;
        } catch {
            // fall back to the list row if the detail call fails
        }
        setSelectedProduct({
            _id: product.id,
            id: product.sku,
            name: product.name,
            category: CATEGORY_ID_TO_NAME[product.category_id] || '',
            price: product.price,
            description: detail.description || product.description || '',
            variants: detail.variants || product.variants || [],
            aboutMaterials: detail.aboutMaterials || product.aboutMaterials || {},
            gallery: detail.gallery || product.gallery || [],
            tags: Array.isArray(product.tags) ? product.tags : [],
            rating: product.rating || 4.5,
        });
        setCurrentView(VIEW.EDIT);
    };

    const handleDeleteProduct = async (id, name) => {
        const confirmed = await confirmDialog.show(
            'Delete Product',
            `Are you sure you want to delete product "${name}" and ALL its variants?`
        );
        if (confirmed) {
            try {
                await deleteProduct(id);
                toast.success("Product deleted successfully");
            } catch (err) {
                // the backend restricts deletion to admins (requireRole('admin')); a manager hitting
                // this endpoint gets 403, so we surface a clear permission message instead of a generic one.
                if (err.response?.status === 403) {
                    toast.error("Only administrators can delete products.");
                } else {
                    toast.error("Failed to delete product. Please try again.");
                }
            }
        }
    };

    // render create product form view
    if (currentView === VIEW.CREATE) {
        return (
            <div className="product-management-page">
                <div className="editor-header">
                    <button onClick={handleBackToList} className="btn-back">
                        &larr; Back to List
                    </button>
                    <h1>Create New Product</h1>
                </div>

                <ProductForm
                    initialData={null}
                    onSuccess={handleBackToList}
                    onCancel={handleBackToList}
                />
            </div>
        );
    }

    // render edit product form view
    if (currentView === VIEW.EDIT && selectedProduct) {
        return (
            <div className="product-management-page">
                <div className="editor-header">
                    <button onClick={handleBackToList} className="btn-back">
                        &larr; Back to List
                    </button>
                    <h1>Edit Product</h1>
                </div>

                <ProductForm
                    initialData={selectedProduct}
                    onSuccess={handleBackToList}
                    onCancel={handleBackToList}
                />
            </div>
        );
    }

    // render list view (VIEW.LIST)
    return (
        <div className="product-management-page">
            <div className="page-header">
                <h1>Product Inventory</h1>
                <div className="header-actions">
                    <button onClick={handleCreateClick} className="btn-create-new">
                        + New Product
                    </button>
                </div>
            </div>

            <div className="product-admin-list">
                <div className="list-header grid-layout-parent">
                    <span>Image</span>
                    <span>ID / Name</span>
                    <span>Category</span>
                    <span>Variants</span>
                    <span>Base Price</span>
                    <span>Actions</span>
                </div>

                {pagination.paginatedItems.map(product => {
                    const variantCount = product.variants?.length || 0;
                    // use min_price / max_price from inventory service (accurate postgres data)
                    const minPrice = Number(product.min_price ?? product.price) || 0;
                    const maxPrice = Number(product.max_price ?? product.price) || 0;
                    const priceDisplay = minPrice !== maxPrice
                        ? `$${minPrice.toFixed(2)} - $${maxPrice.toFixed(2)}`
                        : `$${minPrice.toFixed(2)}`;

                    const mainImg = product.variants?.[0]?.imageUrl || '/img/placeholder.jpg';

                    const categoryDict = { 1: "Rings", 2: "Earrings", 3: "Necklaces", 4: "Bracelets" };
                    const categoryName = categoryDict[product.category_id] || product.category || 'Unknown';

                    return (
                        <div key={product.id} className="admin-product-item grid-layout-parent">
                            <div className="img-wrapper">
                                <img src={mainImg} alt={product.name} />
                            </div>
                            <div className="info-col">
                                <span className="id-badge">{product.id}</span>
                                <span className="name">{product.name}</span>
                            </div>
                            <span className="category">{categoryName}</span>
                            <span className="variants">
                               {variantCount} {variantCount === 1 ? 'variant' : 'variants'}
                            </span>
                            <span className="price">{priceDisplay}</span>
                            
                            <div className="actions">
                                <button
                                    onClick={() => handleEditClick(product)}
                                    className="btn-edit"
                                >
                                    Edit
                                </button>
                                <button
                                    onClick={() => handleDeleteProduct(product.id, product.name)}
                                    className="btn-delete"
                                >
                                    Delete
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>

            {pagination.totalPages > 1 && (
                <Pagination
                    currentPage={pagination.currentPage}
                    totalPages={pagination.totalPages}
                    onPageChange={pagination.goToPage}
                    itemsPerPage={pagination.itemsPerPage}
                    totalItems={pagination.totalItems}
                />
            )}
        </div>
    );
};

export default ProductManagementPage;
