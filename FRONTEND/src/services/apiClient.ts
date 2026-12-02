import axios, { AxiosError, type AxiosInstance } from 'axios';
import type { ApiFailure, ApiResponse } from '@/types';

/** Error normalizado que reciben los hooks (nunca un AxiosError crudo). */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number | null,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// Las acciones sobre ROS pueden tardar (stop espera hasta ~25 s el apagado limpio).
const http: AxiosInstance = axios.create({
  baseURL: '/api',
  timeout: 60000,
  headers: { 'Content-Type': 'application/json' },
});

const isApiFailure = (value: unknown): value is ApiFailure =>
  typeof value === 'object' && value !== null && 'success' in value && (value as { success: unknown }).success === false;

const toApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) return error;
  if (error instanceof AxiosError) {
    const body: unknown = error.response?.data;
    if (isApiFailure(body)) {
      return new ApiError(body.error.message, body.error.code, error.response?.status ?? null, body.error.details);
    }
    if (error.code === 'ECONNABORTED') {
      return new ApiError('La petición tardó demasiado.', 'CLIENT_TIMEOUT', null);
    }
    if (!error.response) {
      return new ApiError('No se pudo contactar al backend. ¿Está corriendo "npm run dev" en /server?', 'NETWORK_ERROR', null);
    }
    return new ApiError(error.message, 'HTTP_ERROR', error.response.status);
  }
  return new ApiError(error instanceof Error ? error.message : 'Error desconocido', 'UNKNOWN', null);
};

const unwrap = <T>(body: ApiResponse<T>): T => {
  if (body.success) return body.data;
  throw new ApiError(body.error.message, body.error.code, null, body.error.details);
};

export const apiClient = {
  async get<T>(url: string, params?: Record<string, string | number | undefined>): Promise<T> {
    try {
      const response = await http.get<ApiResponse<T>>(url, { params });
      return unwrap(response.data);
    } catch (error) {
      throw toApiError(error);
    }
  },

  async post<T, B = Record<string, never>>(url: string, body?: B): Promise<T> {
    try {
      const response = await http.post<ApiResponse<T>>(url, body ?? {});
      return unwrap(response.data);
    } catch (error) {
      throw toApiError(error);
    }
  },

  async delete<T>(url: string): Promise<T> {
    try {
      const response = await http.delete<ApiResponse<T>>(url);
      return unwrap(response.data);
    } catch (error) {
      throw toApiError(error);
    }
  },

  async put<T, B>(url: string, body: B): Promise<T> {
    try {
      const response = await http.put<ApiResponse<T>>(url, body);
      return unwrap(response.data);
    } catch (error) {
      throw toApiError(error);
    }
  },
};
