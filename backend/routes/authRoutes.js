const express = require('express');
const { login, logout, register, getMe, updateProfile } = require('../controllers/authController');
const { authenticate, authorize } = require('../middleware/auth');
const { uploadMemory } = require('../middleware/upload');
const { requestLoginCode } = require('../controllers/loginCodeRecovery');
const { getAvatarPolicy, setAvatarPolicy } = require('../controllers/avatarPolicy');

const branding = require('../controllers/loginBranding');
const router = express.Router();
const appearance = require('../controllers/systemAppearance');
router.get('/system-appearance', appearance.getAppearance);
router.put('/system-appearance', authenticate, authorize('admin'), branding.requireCurrentAdmin, appearance.setAppearance);

router.get('/login-branding', branding.getLogo);
router.put('/login-branding', authenticate, authorize('admin'), branding.requireCurrentAdmin, branding.receiveLogo, branding.setLogo);
router.delete('/login-branding', authenticate, authorize('admin'), branding.requireCurrentAdmin, branding.resetLogo);
router.get('/sidebar-watermark', branding.getWatermark);
router.put('/sidebar-watermark', authenticate, authorize('admin'), branding.requireCurrentAdmin, branding.receiveLogo, branding.setWatermark);
router.delete('/sidebar-watermark', authenticate, authorize('admin'), branding.requireCurrentAdmin, branding.resetWatermark);

router.post('/login', login);
router.post('/forgot-code', requestLoginCode);
router.post('/logout', authenticate, logout);
router.post('/register', authenticate, authorize('admin'), register);
router.get('/me', authenticate, getMe);
router.get('/student-avatar-policy', authenticate, getAvatarPolicy);
router.put('/student-avatar-policy', authenticate, authorize('admin'), setAvatarPolicy);
router.put('/profile', authenticate, (req, res, next) => {
  uploadMemory.single('avatar')(req, res, (err) => {
    if (err) return next(err);
    updateProfile(req, res);
  });
});

module.exports = router;
