import { Router } from 'express'
import { auth } from '../middlewares/auth.middleware.js'
import { requireMembership, requireSameOrganization } from '../middlewares/requireMembership.middleware.js'
import { requireRole } from '../middlewares/RBAC.middleware.js'

import {
  createOrganization,
  getOrganizations,
  getOrganizationBySlug,
  updateOrganization,
  deleteOrganization,
  uploadOrgLogo
} from '../controllers/organizations.controller.js'
import { upload } from '../middlewares/upload.middleware.js'
import { getMyPlan, getMyAccess, activatePlan, syncPlan, cancelPlan } from '../controllers/plan.controller.js'

import {
  inviteUser,
  getMembers,
  updateMemberRole,
  removeMember
} from '../controllers/members.controller.js'

import {
  getDefaultTasks,
  createDefaultTask,
  updateDefaultTask,
  deleteDefaultTask,
  reorderDefaultTasks
} from '../controllers/default-tasks.controller.js'

const router = Router()

router.get('/', auth, getOrganizations)
// «Mi plan» del perfil: antes de '/:slug' para que no lo capture
router.get('/current/plan', auth, requireMembership, requireRole('owner', 'admin'), getMyPlan)
router.get('/current/access', auth, requireMembership, getMyAccess)
router.post('/current/subscription', auth, requireMembership, requireRole('owner'), activatePlan)
router.post('/current/subscription/sync', auth, requireMembership, requireRole('owner'), syncPlan)
router.delete('/current/subscription', auth, requireMembership, requireRole('owner'), cancelPlan)
router.get('/:slug', auth, getOrganizationBySlug)

router.post('/', auth, createOrganization)

router.patch('/:id', auth, requireMembership, requireSameOrganization, requireRole('owner', 'admin'), updateOrganization)

router.delete('/:id', auth, deleteOrganization)

router.post('/:id/logo', auth, requireMembership, requireSameOrganization, requireRole('owner', 'admin'), upload.single('logo'), uploadOrgLogo)

// Members
router.post('/:id/members', auth, requireMembership, requireSameOrganization, requireRole('owner', 'admin'), inviteUser)
router.get('/:id/members', auth, requireMembership, requireSameOrganization, getMembers)
router.patch('/:id/members/:userId', auth, requireMembership, requireSameOrganization, requireRole('owner'), updateMemberRole)
router.delete('/:id/members/:userId', auth, requireMembership, requireSameOrganization, requireRole('owner'), removeMember)

// Default Tasks
router.get('/:id/default-tasks', auth, requireMembership, requireSameOrganization, getDefaultTasks)
router.post('/:id/default-tasks', auth, requireMembership, requireSameOrganization, requireRole('owner', 'admin'), createDefaultTask)
router.patch('/:id/default-tasks/:taskId', auth, requireMembership, requireSameOrganization, requireRole('owner', 'admin'), updateDefaultTask)
router.delete('/:id/default-tasks/:taskId', auth, requireMembership, requireSameOrganization, requireRole('owner', 'admin'), deleteDefaultTask)
router.put('/:id/default-tasks/order', auth, requireMembership, requireSameOrganization, requireRole('owner', 'admin'), reorderDefaultTasks)

export default router