const BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/+$/, '');
const API_URL = `${BASE_URL}/api/v1`;

export const clearAdminSession = () => {
  localStorage.removeItem('barber_token');
  localStorage.removeItem('barber_user');
  window.dispatchEvent(new CustomEvent('admin-session-expired'));
};

export const isJwtValid = (token) => {
  if (!token || typeof token !== 'string') return false;
  try {
    const payloadPart = token.split('.')[1];
    if (!payloadPart) return false;
    const base64 = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded));
    return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
};

export const apiRequest = async (endpoint, options = {}) => {
  const token = localStorage.getItem('barber_token');

  const headers = {
    'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` }),
    ...options.headers,
  };

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.status === 401 || response.status === 403) {
    clearAdminSession();
  }

  if (!response.ok) {
    throw new Error(data?.error || data?.message || 'Ocurrió un error en la solicitud');
  }

  return data;
};

export const isActiveBarber = (barber) =>
  barber?.active === true
  && (barber?.user ? barber.user.active === true : true)
  && String(barber?.displayName || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() !== 'santi';

export const filterActiveBarbers = (barbers) =>
  Array.isArray(barbers) ? barbers.filter(isActiveBarber) : [];

export const filterActiveServices = (services) =>
  Array.isArray(services) ? services.filter((service) => service?.active === true) : [];
