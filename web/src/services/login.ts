// import { encryptCredentials, hashPassword } from '../utils/wasmCrypto';
import { apiUrl } from './api';

// 登录请求参数类型
export interface LoginRequest {
  username: string;
  password: string;
}

// 登录响应类型
export interface LoginResponse {
  access_token: string;
  token_type: string;
  user: {
    id: number;
    username: string;
    email: string;
  };
}

// 错误响应类型
export interface ErrorResponse {
  detail: string;
}

/**
 * 登录服务
 * @param credentials 登录凭据
 * @returns Promise<LoginResponse>
 */
export const login = async (credentials: LoginRequest): Promise<LoginResponse> => {
  try {
    // 使用 WebAssembly 加密用户名和密码
    // const encryptedData = await encryptCredentials(credentials.username, credentials.password);
    // 生成密码哈希用于服务器验证
    // const passwordHash = await hashPassword(credentials.password);
    
    // 使用 FormData 封装登录数据
    const formData = new FormData();
    formData.append('username', credentials.username);
    formData.append('password', credentials.password);
    // formData.append('password', passwordHash); // 发送哈希后的密码
    // formData.append('encrypted_username', encryptedData.encrypted_username);
    // formData.append('encrypted_password', encryptedData.encrypted_password);
    // formData.append('salt', encryptedData.salt);
    // formData.append('iv', encryptedData.iv);

    const response = await fetch(apiUrl('/api/auth/login'), {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      const errorData: ErrorResponse = await response.json();
      throw new Error(errorData.detail || '登录失败');
    }

    const data: LoginResponse = await response.json();
    return data;
  } catch (error) {
    if (error instanceof Error) {
      throw error;
    }
    throw new Error('网络错误，请检查网络连接');
  }
};

/**
 * 检查用户是否已登录
 * @returns boolean
 */
export const isLoggedIn = (): boolean => {
  const token = localStorage.getItem('access_token');
  return !!token;
};

/**
 * 获取存储的访问令牌
 * @returns string | null
 */
export const getAccessToken = (): string | null => {
  return localStorage.getItem('access_token');
};

/**
 * 保存登录信息到本地存储
 * @param loginResponse 登录响应数据
 */
export const saveLoginData = (loginResponse: LoginResponse): void => {
  localStorage.setItem('access_token', loginResponse.access_token);
  localStorage.setItem('user', JSON.stringify(loginResponse.user));
};

/**
 * 清除登录信息
 */
export const clearLoginData = (): void => {
  localStorage.removeItem('access_token');
  localStorage.removeItem('user');
};

/**
 * 获取用户信息
 * @returns 用户信息或 null
 */
export const getUser = (): LoginResponse['user'] | null => {
  const userStr = localStorage.getItem('user');
  if (userStr) {
    try {
      return JSON.parse(userStr);
    } catch {
      return null;
    }
  }
  return null;
};
