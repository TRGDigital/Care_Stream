import { prisma } from '../db/client'
import { createOwnerRouter } from './owner'

export const ownerRouter = createOwnerRouter({ prisma })
