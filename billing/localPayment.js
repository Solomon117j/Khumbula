async function simulateLocalPayment(plan) {
  return {
    success: true,
    reference: `local-${plan.id}-${Date.now()}`,
    amount: plan.priceLabel
  };
}

export { simulateLocalPayment };
