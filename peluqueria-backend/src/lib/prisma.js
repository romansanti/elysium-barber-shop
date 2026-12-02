const { PrismaClient } = require('@prisma/client');

const prisma = globalThis.prisma || new PrismaClient();

globalThis.prisma = prisma;

module.exports = prisma;
