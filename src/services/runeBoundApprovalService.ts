import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../database/prisma.js";

export async function createRuneBoundApprovalRequest(input: {
  guildId: string; creatorId: string; creatureName: string; tierLabel: string; tek: boolean;
  baseStats: number[]; mutationStats: number[]; mutationPoints: number; otherFees: number; baseSubtotal: number;
}) {
  const pending = await prisma.runeBoundMutationApproval.findMany({
    where: { guildId: input.guildId, creatorId: input.creatorId, creatureName: input.creatureName, tierLabel: input.tierLabel, tek: input.tek, mutationPoints: input.mutationPoints, status: "pending" },
    orderBy: { createdAt: "desc" }, take: 20
  });
  const existing = pending.find(item => item.otherFees === input.otherFees &&
    JSON.stringify(item.baseStats) === JSON.stringify(input.baseStats) &&
    JSON.stringify(item.mutationStats) === JSON.stringify(input.mutationStats));
  if (existing) return { request: existing, created: false as const };
  const request = await prisma.runeBoundMutationApproval.create({ data: {
    id: randomUUID(), ...input, baseStats: input.baseStats as Prisma.InputJsonValue,
    mutationStats: input.mutationStats as Prisma.InputJsonValue, status: "pending"
  }});
  return { request, created: true as const };
}

export async function countPendingRuneBoundApprovals(guildId: string) {
  return prisma.runeBoundMutationApproval.count({ where: { guildId, status: "pending" } });
}
export async function listPendingRuneBoundApprovals(guildId: string, take = 8) {
  return prisma.runeBoundMutationApproval.findMany({ where: { guildId, status: "pending" }, orderBy: { createdAt: "asc" }, take });
}
export async function listMyRuneBoundApprovals(guildId: string, creatorId: string) {
  return prisma.runeBoundMutationApproval.findMany({ where: { guildId, creatorId }, orderBy: { createdAt: "desc" }, take: 10 });
}
export async function getRuneBoundApproval(id: string) {
  return prisma.runeBoundMutationApproval.findUnique({ where: { id } });
}
export async function approveRuneBoundMutation(id: string, guildId: string, reviewerId: string, approvedPrice: number, note: string | null) {
  const result = await prisma.runeBoundMutationApproval.updateMany({ where: { id, guildId, status: "pending" }, data: { status: "approved", reviewedBy: reviewerId, approvedPrice, reviewNote: note } });
  return result.count === 1 ? getRuneBoundApproval(id) : null;
}
export async function rejectRuneBoundMutation(id: string, guildId: string, reviewerId: string, note: string) {
  const result = await prisma.runeBoundMutationApproval.updateMany({ where: { id, guildId, status: "pending" }, data: { status: "rejected", reviewedBy: reviewerId, reviewNote: note } });
  return result.count === 1 ? getRuneBoundApproval(id) : null;
}