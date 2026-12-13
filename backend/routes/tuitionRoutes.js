const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const excelUpload = require('../middleware/excelUpload');
const {
  getDiscounts, createDiscount, updateDiscount, deleteDiscount,
} = require('../controllers/tuitionDiscountController');
const {
  getProfiles, getProfileById, createProfile, updateProfile,
  createPayment, updatePayment, deletePayment, getPeriods, createPeriod,
  getMonthlyReport, exportMonthlyPdf, exportMonthlyExcel,
  getPaymentReceiptPdf, getStudentReceipts,
} = require('../controllers/tuitionController');
const { importProfiles, downloadImportTemplate } = require('../controllers/tuitionImportController');
const {
  importPayments, downloadPaymentImportTemplate,
} = require('../controllers/tuitionPaymentImportController');

const { archiveSingle, archiveBulk, listArchived, exportArchived } = require('../controllers/tuitionArchiveController');
const router = express.Router();

router.use(authenticate);
router.use('/receipt-desk', require('./tuitionReceiptDeskRoutes'));

router.get('/student/receipts', authorize('student'), getStudentReceipts);
router.get('/payments/:id/receipt', authorize('admin', 'student'), getPaymentReceiptPdf);

// Teachers need discounts when adding students with tuition in a class
router.get('/discounts', authorize('admin', 'teacher'), getDiscounts);

router.use(authorize('admin'));
router.use('/session-billing', require('./sessionTuitionRoutes'));

router.post('/discounts', createDiscount);
router.put('/discounts/:id', updateDiscount);
router.delete('/discounts/:id', deleteDiscount);

router.get('/profiles', getProfiles);
router.get('/profiles/import-template', downloadImportTemplate);
router.post('/profiles/import', excelUpload.single('file'), importProfiles);
router.get('/profiles/archived', listArchived);
router.get('/profiles/archived/export', exportArchived);
router.post('/profiles/archive', archiveBulk);
router.get('/profiles/:id', getProfileById);
router.post('/profiles', createProfile);
router.put('/profiles/:id', updateProfile);
router.delete('/profiles/:id', archiveSingle);

router.post('/payments', createPayment);
router.get('/payments/import-template', downloadPaymentImportTemplate);
router.post('/payments/import', excelUpload.single('file'), importPayments);
router.put('/payments/:id', updatePayment);
router.delete('/payments/:id', deletePayment);

router.get('/periods', getPeriods);
router.post('/periods', createPeriod);

router.get('/report/monthly', getMonthlyReport);
router.get('/report/monthly/pdf', exportMonthlyPdf);
router.get('/report/monthly/excel', exportMonthlyExcel);

module.exports = router;
