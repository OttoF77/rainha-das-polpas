"use client";

import { CustomerAccount } from "./CustomerAccount";
import { Modal } from "./Modal";

export function CustomerAccountModal({ onClose, purchaseLogin }: { onClose: () => void; purchaseLogin?: boolean }) {
  return (
    <Modal labelId="customer-account-title" onClose={onClose}>
      <CustomerAccount onClose={onClose} purchaseLogin={purchaseLogin} />
    </Modal>
  );
}
