import api from './api';

export const authService = {
  login: (username, code) => api.post('/auth/login', { username, code }),
  logout: () => api.post('/auth/logout'),
  getMe: () => api.get('/auth/me'),
  updateProfile: (formData) => api.put('/auth/profile', formData),
};

export const userService = {
  getBulkCandidates: () => api.get('/users', { params: { bulk: 1 } }),
  getAll: (classId) => api.get('/users', { params: classId ? { class_id: classId } : {} }),
  getProfile: (id) => api.get(`/users/${id}/profile`),
  deleteBulk: (ids) => api.post('/users/bulk-delete', { ids }),
  updateManagedProfile: (id, formData) => api.put(`/users/${id}/profile`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  listAdmins: () => api.get('/users/admins'),
  listTeachers: () => api.get('/users/teachers'),
  create: (data) => api.post('/users', data),
  update: (id, data) => api.put(`/users/${id}`, data),
  delete: (id) => api.delete(`/users/${id}`),
  uploadAvatar: (id, formData) => api.post(`/users/${id}/avatar`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
};

export const classService = {
  getCreationTeachers: branch => api.get('/classes/creation-teachers', { params: { branch } }),
  getManagementAccess: () => api.get('/classes/management-access'),
  setPrice: (id,class_fee) => api.patch(`/classes/${id}/price`,{class_fee}),
  quoteEnrollment: (id, start_date) => api.get(`/classes/${id}/enrollment-quote`, { params: { start_date } }),
  getAll: (params) => api.get('/classes', { params: params || {} }),
  getShareTargets: (excludeClassId) => api.get('/classes/share-targets', {
    params: excludeClassId ? { exclude_class_id: excludeClassId } : {},
  }),
  getById: (id) => api.get(`/classes/${id}`),
  create: (data) => api.post('/classes', data),
  update: (id, data) => api.put(`/classes/${id}`, data),
  setKind:(id,class_kind)=>api.patch(`/classes/${id}/kind`,{class_kind}),
  uploadAvatar: (id, formData) => api.post(`/classes/${id}/avatar`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  delete: (id) => api.delete(`/classes/${id}`),
  addMember: (classId, userId) => api.post(`/classes/${classId}/members`, { user_id: userId }),
  createStudent: (classId, data) => api.post(`/classes/${classId}/students`, data),
  updateStudent: (classId, userId, data) => api.put(`/classes/${classId}/members/${userId}`, data),
  setFeeRenewal: (classId, userId, data) => api.patch(`/classes/${classId}/members/${userId}/fee-renewal`, data),
  syncUsernames: (classId) => api.post(`/classes/${classId}/sync-usernames`),
  removeMember: (classId, userId) => api.delete(`/classes/${classId}/members/${userId}`),
  removeAllStudents: (classId) => api.delete(`/classes/${classId}/students`),
  getLinkedStudents: (classId, search='') => api.get(`/classes/${classId}/linked-students`,{params:{search}}),
  getAvailableStudents: (classId) => api.get(`/classes/${classId}/available-students`),
  getAvailableTeachers: (classId) => api.get(`/classes/${classId}/available-teachers`),
  addTeacher: (classId, userId) => api.post(`/classes/${classId}/teachers`, { user_id: userId }),
  removeTeacher: (classId, userId) => api.delete(`/classes/${classId}/teachers/${userId}`),
  importStudents: (classId, formData) => api.post(`/classes/${classId}/import-students`, formData),
  downloadImportTemplate: (classId) => api.get(`/classes/${classId}/import-template`, { responseType: 'blob' }),
  getNextStudentCode: (classId,prefix) => api.get(`/classes/${classId}/next-student-code`,{params:{prefix}}),
  getPendingWork: (classId) => api.get(`/classes/${classId}/pending-work`),
  sendReminders: (classId, data) => api.post(`/classes/${classId}/send-reminders`, data || {}),
  exportGradesExcel: (classId) => api.get(`/classes/${classId}/grades-export`, { responseType: 'blob' }),
};

export const notificationService = {
  getUnread: () => api.get('/notifications/unread', { skipGlobalLogout: true }),
  getUnreadCount: () => api.get('/notifications/unread-count', { skipGlobalLogout: true }),
  getList: (params) => api.get('/notifications', { params, skipGlobalLogout: true }),
  markRead: (id) => api.post(`/notifications/${id}/read`),
  markAllRead: () => api.post('/notifications/read-all'),
};

export const lessonService = {
  getByClass: (classId) => api.get(`/lessons/${classId}`),
  create: (classId, data) => api.post(`/lessons/${classId}`, data),
  updateCover: (id, data) => api.put(`/lessons/${id}/cover`, data),
  removeCover: (id) => api.delete(`/lessons/${id}/cover`),
  delete: (id) => api.delete(`/lessons/${id}`),
  share: (id, targetClassIds) => api.post(`/lessons/${id}/share`, { target_class_ids: targetClassIds }),
};

export const assignmentService = {
  getGroups: (classId, signal) => api.get(`/assignments/groups/${classId}`, { signal }),
  saveGroup: (classId, group) => group.id ? api.put(`/assignments/groups/${classId}/${group.id}`, { name: group.name })
    : api.post(`/assignments/groups/${classId}`, { name: group.name }),
  deleteGroup: (classId, groupId) => api.delete(`/assignments/groups/${classId}/${groupId}`),
  moveToGroup: (id, group_id) => api.patch(`/assignments/${id}/group`, { group_id }),
  getAll: (classId) => api.get('/assignments', { params: { class_id: classId } }),
  create: (data) => api.post('/assignments', data),
  update: (id, data) => api.put(`/assignments/${id}`, data),
  delete: (id) => api.delete(`/assignments/${id}`),
  upload: (formData) => api.post('/assignments/upload', formData),
  submitLink: (data) => api.post('/assignments/upload', data),
  getSubmissions: (assignmentId) => api.get(`/assignments/${assignmentId}/submissions`),
  grade: (id, data) => api.put(`/assignments/submissions/${id}/grade`, data),
  deleteSubmission: (id) => api.delete(`/assignments/submissions/${id}`),
  setVisibility: (id, data) => api.patch(`/assignments/${id}/visibility`, data),
  getStudentAccess: (id) => api.get(`/assignments/${id}/student-access`),
  setStudentAccess: (id, data) => api.put(`/assignments/${id}/student-access`, data),
  share: (id, targetClassIds) => api.post(`/assignments/${id}/share`, { target_class_ids: targetClassIds }),
};

export const quizService = {
  getAll: (classId) => api.get('/quizzes', { params: { class_id: classId } }),
  getById: (id) => api.get(`/quizzes/${id}`, { skipGlobalLogout: true }),
  create: (data) => api.post('/quizzes', data),
  update: (id, data) => api.put(`/quizzes/${id}`, data),
  delete: (id) => api.delete(`/quizzes/${id}`),
  getSubmissions: (quizId) => api.get(`/quizzes/${quizId}/submissions`),
  submit: (data) => api.post('/quizzes/submit', data, { skipGlobalLogout: true }),
  submitAttachment: (data) => {
    if (data instanceof FormData) {
      return api.post('/quizzes/submit-attachment', data);
    }
    return api.post('/quizzes/submit-attachment', data);
  },
  gradeSubmission: (id, data) => api.put(`/quizzes/submissions/${id}/grade`, data),
  deleteSubmission: (id) => api.delete(`/quizzes/submissions/${id}`),
  resetSubmissions: (id) => api.post(`/quizzes/${id}/reset-submissions`),
  parseImportFile: (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post('/quizzes/parse-docx', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  downloadImportTemplate: (format = 'docx') => api.get('/quizzes/import-template', {
    params: { format },
    responseType: 'blob',
  }),
  setVisibility: (id, data) => api.patch(`/quizzes/${id}/visibility`, data),
  setShowResults: (id, data) => api.patch(`/quizzes/${id}/show-results`, data),
  getStudentAccess: (id) => api.get(`/quizzes/${id}/student-access`),
  setStudentAccess: (id, data) => api.put(`/quizzes/${id}/student-access`, data),
  share: (id, targetClassIds) => api.post(`/quizzes/${id}/share`, { target_class_ids: targetClassIds }),
};

export const feeDebtService = {
  listWithdrawn: () => api.get('/fee-debts/withdrawn'),
  getWithdrawn: id => api.get(`/fee-debts/withdrawn/${id}`),
  getReturnClasses: id => api.get(`/fee-debts/withdrawn/${id}/classes`),
  deleteWithdrawn: id => api.delete(`/fee-debts/withdrawn/${id}`, { data: { confirm: true } }),
  getAll: () => api.get('/fee-debts'),
  settle: (id) => api.patch(`/fee-debts/${id}/settle`, { confirm_paid: true }),
  exportExcel: () => api.get('/fee-debts/export', { responseType: 'blob' }),
};

export const discussionService = {
  getByClass: (classId) => api.get(`/discussions/class/${classId}`),
  create: (data) => {
    const isFormData = typeof FormData !== 'undefined' && data instanceof FormData;
    return api.post('/discussions', data, isFormData ? {
      headers: { 'Content-Type': 'multipart/form-data' },
    } : undefined);
  },
  update: (discussionId, data) => {
    const isFormData = typeof FormData !== 'undefined' && data instanceof FormData;
    return api.put(`/discussions/${discussionId}`, data, isFormData ? {
      headers: { 'Content-Type': 'multipart/form-data' },
    } : undefined);
  },
  delete: (discussionId) => api.delete(`/discussions/${discussionId}`),
  getComments: (discussionId) => api.get(`/discussions/${discussionId}/comments`),
  addComment: (discussionId, data) => {
    const isFormData = typeof FormData !== 'undefined' && data instanceof FormData;
    return api.post(`/discussions/${discussionId}/comments`, data, isFormData ? {
      headers: { 'Content-Type': 'multipart/form-data' },
    } : undefined);
  },
  toggleLike: (discussionId) => api.post(`/discussions/${discussionId}/like`),
};

export const dashboardService = {
  getStats: () => api.get('/dashboard'),
  getHonorBoard: (classId) => api.get('/dashboard/honor', { params: { class_id: classId } }),
};

export const attendanceService = {
  getByClass: (classId) => api.get(`/attendance/class/${classId}`),
  getAll: (params) => api.get('/attendance', { params }),
  getDetail: (sessionId) => api.get(`/attendance/${sessionId}`),
  getByDate: (classId, date) => api.get('/attendance/by-date', { params: { class_id: classId, date } }),
  submit: (data) => api.post('/attendance', data),
  exportDetailPdf: (sessionId, signal) => api.get(`/attendance/${sessionId}/pdf`, { responseType: 'blob', signal }),
  exportMonthlyPdf: (classId, month) => api.get('/attendance/monthly-report/pdf', {
    params: { class_id: classId, month },
    responseType: 'blob',
  }),
};

export const scheduleService = {
  getMonth: (classId, month) => api.get(`/schedule/class/${classId}`, { params: { month } }),
  save: (classId, data) => api.put(`/schedule/class/${classId}`, data),
  book: (slotId) => api.post(`/schedule/slots/${slotId}/book`),
  cancelBooking: (slotId) => api.delete(`/schedule/slots/${slotId}/book`),
};

export const onlineSessionService = {
  getByClass: (classId) => api.get('/online-sessions', { params: { class_id: classId } }),
  create: (data) => api.post('/online-sessions', data),
  end: (id) => api.post(`/online-sessions/${id}/end`),
  delete: (id) => api.delete(`/online-sessions/${id}`),
};

export const tuitionService = {
  getReceiptDraft: (profileId, paymentId) => api.get(`/tuition/receipt-desk/profiles/${profileId}/payments/${paymentId}/draft`),
  previewReceiptDraft: (profileId, paymentId, details) => api.post(`/tuition/receipt-desk/profiles/${profileId}/payments/${paymentId}/preview`, details, { responseType: 'blob' }),
  sendReceipt: (profileId,paymentId,details) => api.post(`/tuition/receipt-desk/profiles/${profileId}/payments/${paymentId}/send`, { details }),
  getDiscounts: () => api.get('/tuition/discounts'),
  createDiscount: (data) => api.post('/tuition/discounts', data),
  updateDiscount: (id, data) => api.put(`/tuition/discounts/${id}`, data),
  deleteDiscount: (id) => api.delete(`/tuition/discounts/${id}`),

  getProfiles: (params) => api.get('/tuition/profiles', { params }),
  getProfile: (id) => api.get(`/tuition/profiles/${id}`),
  getReceiptProfile: (id) => api.get(`/tuition/receipt-desk/profiles/${id}`),
  createProfile: (data) => api.post('/tuition/profiles', data),
  updateProfile: (id, data) => api.put(`/tuition/profiles/${id}`, data),
  deleteProfile: (id) => api.delete(`/tuition/profiles/${id}`),
  archiveProfiles: (ids) => api.post('/tuition/profiles/archive', { ids }),
  exportArchivedProfiles: () => api.get('/tuition/profiles/archived/export', { responseType: 'blob' }),
  getArchivedProfiles: (before) => api.get('/tuition/profiles/archived', { params: { before } }),
  importProfiles: (formData) => api.post('/tuition/profiles/import', formData),
  downloadImportTemplate: () => api.get('/tuition/profiles/import-template', { responseType: 'blob' }),
  importPayments: (formData) => api.post('/tuition/payments/import', formData),
  downloadPaymentImportTemplate: () => api.get('/tuition/payments/import-template', { responseType: 'blob' }),

  createPayment: (data) => api.post('/tuition/payments', data),
  updatePayment: (id, data) => api.put(`/tuition/payments/${id}`, data),
  deletePayment: (id) => api.delete(`/tuition/payments/${id}`),
  getMyReceipts: () => api.get('/tuition/student/receipts'),
  getPaymentReceipt: (id) => api.get(`/tuition/payments/${id}/receipt`, { responseType: 'blob' }),

  getPeriods: (params) => api.get('/tuition/periods', { params }),
  createPeriod: (data) => api.post('/tuition/periods', data),

  getMonthlyReport: (subject, month, classIds) => api.get('/tuition/report/monthly', {
    params: {
      subject,
      month,
      class_ids: classIds?.length ? classIds.join(',') : undefined,
    },
  }),
  exportMonthlyPdf: (subject, month, classIds) => api.get('/tuition/report/monthly/pdf', {
    params: {
      subject,
      month,
      class_ids: classIds?.length ? classIds.join(',') : undefined,
    },
    responseType: 'blob',
  }),
};

export const studentService = {
  changeReservation: (id,action) => api.patch(`/students/enroll/${id}/reservation`,{action}),
  getCourses: (params) => api.get('/students/courses', { params }),
  createCourse: (data) => api.post('/students/courses', data),
  updateCourse: (id, data) => api.put(`/students/courses/${id}`, data),
  deleteCourse: (id) => api.delete(`/students/courses/${id}`),

  getOverview: (params) => api.get('/students/overview', { params }),
  exportCenterExcel: (branch) => api.get('/students/export/excel', { params: { branch }, responseType: 'blob' }),
  getNextCode: (subject, prefix) => api.get('/students/next-code', { params: { subject, prefix: prefix || undefined } }),
  createEnrollment: (data) => api.post('/students/enroll', data),
  updateEnrollment: (id, data) => api.put(`/students/enroll/${id}`, data),
  transferClass: (id, data) => api.post(`/students/enroll/${id}/transfer`, data),
};

export const auditService = {
  getLogs: (params) => api.get('/audit/logs', { params }),
  getDeletionRequests: (params) => api.get('/audit/deletion-requests', { params }),
  getPendingCount: () => api.get('/audit/deletion-requests/pending-count', { skipGlobalLogout: true }),
  approveDeletion: (id, data) => api.post(`/audit/deletion-requests/${id}/approve`, data),
  rejectDeletion: (id, data) => api.post(`/audit/deletion-requests/${id}/reject`, data),
};

export const promoService = {
  getBanners: (params) => api.get('/promo/banners', { params }),
  getCourses: (params) => api.get('/promo/courses', { params }),
  createBanner: (formData) => api.post('/promo/banners', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  updateBanner: (id, formData) => api.put(`/promo/banners/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  deleteBanner: (id) => api.delete(`/promo/banners/${id}`),
  createCourse: (formData) => api.post('/promo/courses', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  updateCourse: (id, formData) => api.put(`/promo/courses/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  deleteCourse: (id) => api.delete(`/promo/courses/${id}`),
  registerCourse: (id, data) => api.post(`/promo/courses/${id}/register`, data),
  joinCourseClass: (id) => api.post(`/promo/courses/${id}/join`),
  getRegistrations: (params) => api.get('/promo/registrations', { params }),
  updateRegistration: (id, data) => api.patch(`/promo/registrations/${id}`, data),
  getStudents: () => api.get('/promo/students'),
  getApprovedForClass: (classId) => api.get(`/promo/classes/${classId}/approved-students`),
  addApprovedToClass: (classId, studentUserId) => api.post(
    `/promo/classes/${classId}/add-approved`,
    { student_user_id: studentUserId },
  ),
};
