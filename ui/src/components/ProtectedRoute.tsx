import { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';

export function AdminRoute({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { status, isAdmin } = useAuth();

  if (status === 'loading') {
    return <Skeleton className="w-full h-full" />;
  }

  if (status !== 'authenticated') {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!isAdmin) {
    return <Navigate to="/login" state={{ from: location, adminRequired: true }} replace />;
  }

  return <>{children}</>;
}
