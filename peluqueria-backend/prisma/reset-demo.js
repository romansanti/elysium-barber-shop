require('dotenv').config();
const prisma = require('../src/lib/prisma');

const resetDemoData = async () => {
  const result = await prisma.$transaction(async (tx) => {
    const allProducts = await tx.product.findMany({ select: { id: true, name: true } });
    const productIds = allProducts
      .filter(({ name }) => /\b(test|demo|pruebas?)\b/i.test(name))
      .map(({ id }) => id);

    const notifications = await tx.notification.deleteMany();
    const payments = await tx.payment.deleteMany();
    const saleItems = await tx.saleItem.deleteMany();
    const stockMovements = await tx.stockMovement.deleteMany();
    const cashMovements = await tx.cashMovement.deleteMany();
    const sales = await tx.sale.deleteMany();
    const appointments = await tx.appointment.deleteMany();
    const settlements = await tx.settlement.deleteMany();
    const customers = await tx.customer.deleteMany();
    const products = productIds.length
      ? await tx.product.deleteMany({ where: { id: { in: productIds } } })
      : { count: 0 };

    return {
      notifications: notifications.count,
      payments: payments.count,
      saleItems: saleItems.count,
      stockMovements: stockMovements.count,
      cashMovements: cashMovements.count,
      sales: sales.count,
      appointments: appointments.count,
      settlements: settlements.count,
      customers: customers.count,
      testProducts: products.count,
    };
  });

  console.log('Datos transaccionales y de prueba eliminados:', JSON.stringify(result));
  console.log('Se conservaron User, Barber, Service y los productos que no son de prueba.');
};

resetDemoData()
  .catch((error) => {
    console.error('No se pudieron limpiar los datos de prueba:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
