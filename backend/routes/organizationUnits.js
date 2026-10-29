const express=require('express');
function createOrganizationRouter({auth,service}){const r=express.Router();r.use('/api/organization',auth.authenticateToken,(req,res,next)=>{res.set('Cache-Control','no-store');next();});const actor=req=>String(req.user.employeeNumber);const run=fn=>async(req,res)=>{try{res.json(await fn(req));}catch(e){if(!e.status)console.error('organization:',e.code||'unavailable');res.status(e.status||(e.code==='ER_DUP_ENTRY'?409:503)).json({error:e.status?e.message:e.code==='ER_DUP_ENTRY'?'This sub-department code or employee assignment already exists.':'Organization update unavailable. Refresh and try again.'});}};
 r.get('/api/organization',run(req=>service.dashboard(actor(req))));
 r.post('/api/organization/subdepartments',run(req=>service.create(actor(req),req.body)));
 r.post('/api/organization/subdepartments/:id/decision',run(req=>service.decide(actor(req),Number(req.params.id),req.body)));
 r.put('/api/organization/subdepartments/:id/head',run(req=>service.appoint(actor(req),Number(req.params.id),req.body)));
 r.post('/api/organization/members',run(req=>service.assign(actor(req),req.body)));
 r.delete('/api/organization/members/:employee',run(req=>service.remove(actor(req),req.params.employee)));
 r.put('/api/organization/departments/:code/type',run(req=>service.classify(actor(req),req.params.code,req.body)));
 return r;}
module.exports={createOrganizationRouter};
