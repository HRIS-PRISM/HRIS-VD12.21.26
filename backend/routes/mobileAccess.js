const express = require('express');

function createMobileAccessRouter({ authenticateToken, requireTechnical, logAudit, access }) {
  const router = express.Router();
  router.use('/api/mobile-access', authenticateToken, requireTechnical, (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  const run = (fn) => async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (error) {
      if (!error.status) console.error('mobile-access:', error.code || error.message);
      res.status(error.status || 503).json({ error: error.status ? error.message : 'Mobile access settings are unavailable. Try again.' });
    }
  };
  const actor = (req) => String(req.user.employeeNumber);
  const logged = (req, text, target = null) => logAudit?.(req.user, `Changed mobile access: ${text}`, 'mobile_access', null, target);

  router.get('/api/mobile-access', run(() => access.overview()));
  router.get('/api/mobile-access/punches', run(() => access.recentPunches()));
  router.put('/api/mobile-access/switch', run(async (req) => {
    logged(req, await access.setSwitch(actor(req), String(req.body?.key || ''), req.body?.enabled));
    return access.overview();
  }));
  router.post('/api/mobile-access/offices', run(async (req) => {
    logged(req, await access.addOffice(actor(req), req.body?.code));
    return access.overview();
  }));
  router.delete('/api/mobile-access/offices/:code', run(async (req) => {
    logged(req, await access.removeOffice(actor(req), req.params.code));
    return access.overview();
  }));
  router.put('/api/mobile-access/people/:employee', run(async (req) => {
    const employee = String(req.params.employee).trim();
    logged(req, await access.setPerson(actor(req), employee, req.body?.enabled), employee);
    return access.overview();
  }));
  return router;
}

module.exports = { createMobileAccessRouter };
