import api from './client';

// get /api/analytics - aggregated store report (orders + revenue from postgres, top-rated products
// from mongo). requires the admin (or analytics-reader) role; the spa dashboard uses it as admin.
export const getAnalytics = () => api.get('/api/analytics');
