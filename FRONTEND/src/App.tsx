import { RealtimeProvider } from '@/context/RealtimeProvider';
import { DashboardPage } from '@/pages/dashboard';

export const App = () => (
  <RealtimeProvider>
    <DashboardPage />
  </RealtimeProvider>
);
