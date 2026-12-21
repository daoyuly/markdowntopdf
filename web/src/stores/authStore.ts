import { create } from 'zustand'
import {
  clearLoginData,
  getUser,
  isLoggedIn as hasStoredLogin,
  login,
  saveLoginData,
} from '../services/login'

interface AuthState {
  isLoggedIn: boolean
  user: {
    email: string
    name: string
  } | null
  login: (email: string, password: string) => Promise<boolean>
  logout: () => void
}

const storedUser = getUser()

export const useAuthStore = create<AuthState>((set) => ({
  isLoggedIn: hasStoredLogin() && storedUser !== null,
  user: storedUser
    ? { email: storedUser.email, name: storedUser.username }
    : null,
  login: async (email: string, password: string) => {
    const response = await login({
      username: email,
      password
    })
    if (response?.user?.id) {
      saveLoginData(response)
      set({
        isLoggedIn: true,
        user: {
          email: response.user.email,
          name: response.user.username
        }
      })
      return true
    }
    return false
  },
  logout: () => {
    clearLoginData()
    set({
      isLoggedIn: false,
      user: null
    })
  }
}))
