const express = require('express');
const { listFeeDebts, exportFeeDebts, settleFeeDebt } = require('../controllers/feeDebtController');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate);
router.get('/', authorize('admin'), listFeeDebts);
router.get('/export', authorize('admin'), exportFeeDebts);
router.patch('/:id/settle', authorize('admin'), settleFeeDebt);

module.exports = router;
