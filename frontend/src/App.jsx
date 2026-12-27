import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { BrandingProvider } from './context/BrandingContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import AuthSessionHandler from './components/auth/AuthSessionHandler';
import MainLayout from './layouts/MainLayout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import ClassesPage from './pages/ClassesPage';
import ClassDetailPage from './pages/ClassDetailPage';
import QuizPage from './pages/QuizPage';
import UsersPage from './pages/UsersPage';
import HonorPage from './pages/HonorPage';
import AttendancePage from './pages/AttendancePage';
import TeachingPayrollPage from './pages/TeachingPayrollPage';
import StaffClockPage from './pages/StaffClockPage';
import StaffDepartmentPage from './pages/StaffDepartmentPage';
import StaffRotaPage from './pages/StaffRotaPage';
import TuitionPage from './pages/TuitionPage';
import TuitionReceiptDeskPage from './pages/TuitionReceiptDeskPage';
import FeeDebtPage from './pages/FeeDebtPage';
import StudentsPage from './pages/StudentsPage';
import CommunityPage from './pages/CommunityPage';
import EventHubPage from './pages/EventHubPage';
import CourseStudyPlansPage from './pages/CourseStudyPlansPage';
import AdminStaffPage from './pages/AdminStaffPage';
import AuditPage from './pages/AuditPage';
import MyReceiptsPage from './pages/MyReceiptsPage';
import ProfilePage from './pages/ProfilePage';
import PromoCoursesPage from './pages/PromoCoursesPage';
import AIChatbot from "./components/ai/AIChatbot";

function HomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={user?.role === 'admin' ? '/dashboard' : '/event-hub'} replace />;
}

function App() {
  return (
    <AuthProvider><BrandingProvider>
      <BrowserRouter>
        <AuthSessionHandler />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<MainLayout />}>
            <Route path="/" element={<HomeRedirect />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/classes" element={<ClassesPage />} />
            <Route path="/community" element={<CommunityPage />} />
            <Route path="/event-hub" element={<EventHubPage />} />
            <Route path="/classes/:id" element={<ClassDetailPage />} />
            <Route path="/quizzes/:id" element={<QuizPage />} />
            <Route path="/users" element={<UsersPage />} />
            <Route path="/profile/:userId" element={<ProfilePage />} />
            <Route path="/promo" element={<PromoCoursesPage />} />
            <Route path="/honor" element={<HonorPage />} />
            <Route path="/attendance" element={<AttendancePage />} />
            <Route path="/teaching-payroll" element={<TeachingPayrollPage />} />
            <Route path="/staff-clock" element={<StaffClockPage />} />
            <Route path="/staff-departments" element={<StaffDepartmentPage />} />
            <Route path="/staff-rota" element={<StaffRotaPage />} />
            <Route path="/tuition" element={<TuitionPage />} />
            <Route path="/tuition-receipts" element={<TuitionReceiptDeskPage />} />
            <Route path="/fee-debts" element={<FeeDebtPage />} />
            <Route path="/students" element={<StudentsPage />} />
            <Route path="/course-study-plans" element={<CourseStudyPlansPage />} />
            <Route path="/admin-staff" element={<AdminStaffPage />} />
            <Route path="/audit" element={<AuditPage />} />
            <Route path="/my-receipts" element={<MyReceiptsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
         <AIChatbot />
      </BrowserRouter>
    </BrandingProvider></AuthProvider>
  );
}

export default App;
