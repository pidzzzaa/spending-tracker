    // Manual form
    $$('#tx-type-seg .seg-btn').forEach(b => b.addEventListener('click', () => setManualType(b.dataset.value)));
    $('tx-wallet').addEventListener('change', syncTxPaymentWalletRow);
    $('manual-form').addEventListener('submit', handleManualSubmit);