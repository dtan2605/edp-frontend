import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'
import { useI18n } from './i18n'
import { BatchScreen } from './batch/BatchScreen'
import { AccountScreen } from './screens/AccountScreen'
import { AdminScreen } from './screens/AdminScreen'
import { ChangePasswordScreen } from './screens/ChangePasswordScreen'
import { ExportScreen } from './screens/ExportScreen'
import { LibraryScreen } from './screens/LibraryScreen'
import { LoginScreen } from './screens/LoginScreen'
import { MfaScreen } from './screens/MfaScreen'
import { RegisterScreen } from './screens/RegisterScreen'
import { ResultScreen } from './screens/ResultScreen'
import { ThemeScreen } from './screens/ThemeScreen'
import { AuthProvider, useAuth } from './state/AuthContext'
import { ToastProvider } from './state/Toast'

function Splash() {
  const { t } = useI18n()
  return (
    <div className="splash" role="status">
      {t('common.loading')}
    </div>
  )
}

/** Chặn màn hình cần đăng nhập: chưa đăng nhập thì sang `/login` và nhớ đường dẫn để quay lại; mật khẩu tạm thì ép đổi trước. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  const loc = useLocation()
  if (state.status === 'loading') return <Splash />
  if (state.status === 'anon') return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />
  if (state.user.must_change_password && loc.pathname !== '/change-password') return <Navigate to="/change-password" replace />
  return <>{children}</>
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginScreen />} />
      <Route path="/register" element={<RegisterScreen />} />
      <Route path="/mfa" element={<MfaScreen />} />
      <Route
        path="/account"
        element={
          <RequireAuth>
            <AccountScreen />
          </RequireAuth>
        }
      />
      <Route
        path="/admin"
        element={
          <RequireAuth>
            <AdminScreen />
          </RequireAuth>
        }
      />
      <Route
        path="/change-password"
        element={
          <RequireAuth>
            <ChangePasswordScreen />
          </RequireAuth>
        }
      />
      <Route
        path="/library"
        element={
          <RequireAuth>
            <LibraryScreen tab="editing" />
          </RequireAuth>
        }
      />
      <Route path="/library/all" element={<RequireAuth><LibraryScreen tab="all" /></RequireAuth>} />
      <Route
        path="/images/:id/theme"
        element={
          <RequireAuth>
            <ThemeScreen />
          </RequireAuth>
        }
      />
      <Route
        path="/images/:id/result"
        element={
          <RequireAuth>
            <ResultScreen />
          </RequireAuth>
        }
      />
      <Route
        path="/batches/:id"
        element={
          <RequireAuth>
            <BatchScreen />
          </RequireAuth>
        }
      />
      <Route
        path="/export"
        element={
          <RequireAuth>
            <ExportScreen />
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/library" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
