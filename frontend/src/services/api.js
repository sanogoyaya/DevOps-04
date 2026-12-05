const API_BASE_URL = 'http://localhost:8080';

export async function apiRequest(endpoint, options = {}) {
  const token = localStorage.getItem('recettepay_token');

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || data.message || 'Request failed');
  }

  return data;
}

export async function login(phone, password) {
  const data = await apiRequest('/api/accounts/auth/login', {
    method: 'POST',
    body: JSON.stringify({ phone, password }),
  });

  localStorage.setItem('recettepay_token', data.token);
  localStorage.setItem('recettepay_user', JSON.stringify(data.user));

  return data;
}

export async function getMyAccount() {
  return apiRequest('/api/accounts/me');
}

export async function getNotifications() {
  return apiRequest('/api/notifications/notifications');
}

export function logout() {
  localStorage.removeItem('recettepay_token');
  localStorage.removeItem('recettepay_user');
}

export async function getPayments() {
  return apiRequest('/api/payments/');
}
