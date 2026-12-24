import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  ORDER_ROLES_KEY,
  OrderRole,
} from '../decorators/order-roles.decorator.js';

@Injectable()
export class OrderRoleGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<OrderRole[]>(
      ORDER_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRoles?.length) return true;

    const req = context.switchToHttp().getRequest();
    const userId: number | undefined = req.user?.id;
    if (!userId) {
      throw new ForbiddenException('Authentication required');
    }

    const orderId = Number(req.params?.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      throw new BadRequestException('Invalid order ID');
    }

    const order = await this.prisma.order.findFirst({
      where: { id: orderId, deleted_at: null },
      select: {
        id: true,
        creatorId: true,
        pickupHeroId: true,
        admins: { where: { userId, deleted_at: null }, select: { id: true } },
        participants: { where: { userId, deleted_at: null }, select: { id: true } },
      },
    });

    if (!order) {
      throw new NotFoundException(`Order #${orderId} not found`);
    }

    const userRoles: OrderRole[] = [];
    if (order.creatorId === userId) userRoles.push('CREATOR');
    if (order.admins.length > 0) userRoles.push('ADMIN');
    if (order.pickupHeroId === userId) userRoles.push('PICKUP_HERO');
    if (order.participants.length > 0) userRoles.push('PARTICIPANT');

    if (!requiredRoles.some((role) => userRoles.includes(role))) {
      throw new ForbiddenException('You do not have permission to access this order');
    }

    req.orderRoles = userRoles;
    return true;
  }
}
