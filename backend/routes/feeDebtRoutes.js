const express = require('express');
const { listFeeDebts, exportFeeDebts, settleFeeDebt } = require('../controllers/feeDebtController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);
router.get('/', authorize('admin'), listFeeDebts);
router.get('/export', authorize('admin'), exportFeeDebts);
const withdrawn = require('../controllers/withdrawnStudentsController');
const handle = action => async (req, res) => {
  try { await action(req, res); }
  catch (error) {
    console.error('Withdrawn students:', error.message);
    res.status(500).json({ message: 'Không thể xử lý hồ sơ học viên đã nghỉ.' });
  }
};
router.get('/withdrawn', authorize('admin'), handle(withdrawn.list));
router.get('/withdrawn/:id', authorize('admin'), handle(withdrawn.get));
router.get('/withdrawn/:id/classes', authorize('admin'), handle(withdrawn.classes));
router.delete('/withdrawn/:id', authorize('admin'), handle(withdrawn.remove));

router.patch('/:id/settle', authorize('admin'), settleFeeDebt);

module.exports = router;
