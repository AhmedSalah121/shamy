import { SetMetadata } from '@nestjs/common';

export type OrderRole = 'CREATOR' | 'ADMIN' | 'PICKUP_HERO' | 'PARTICIPANT';

export const ALL_ORDER_ROLES: OrderRole[] = [
  'CREATOR',
  'ADMIN',
  'PICKUP_HERO',
  'PARTICIPANT',
];

export const ORDER_ROLES_KEY = 'order_roles';

export const OrderRoles = (...roles: OrderRole[]) =>
  SetMetadata(ORDER_ROLES_KEY, roles);
