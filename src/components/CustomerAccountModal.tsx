"use client";

import { CustomerAccount } from "./CustomerAccount";
import { Modal } from "./Modal";

export function CustomerAccountModal({ onClose, purchaseLogin, onOpenCart, initialTab }: {
  onClose: () => void;
  purchaseLogin?: boolean;
  onOpenCart?: () => void;
  initialTab?: "orders" | "profile";
}) {
  return (
    <Modal labelId="customer-account-title" onClose={onClose}>
      <CustomerAccount onClose={onClose} purchaseLogin={purchaseLogin} onOpenCart={onOpenCart} initialTab={initialTab} />
    </Modal>
  );
}
