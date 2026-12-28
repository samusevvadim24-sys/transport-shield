import { Removal } from "../../../Modal";

interface DeleteCustomerModalProps {
  isOpen: boolean;
  customer: {
    id: number;
    name: string;
    number?: string | null;
  } | null;
  loading?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export default function DeleteCustomerModal({
  isOpen,
  customer,
  loading = false,
  errorMessage = null,
  onClose,
  onConfirm,
}: DeleteCustomerModalProps) {
  if (!isOpen || !customer) return null;
  return (
    <Removal
      title="Удалить заказчика?"
      loading={loading}
      onClose={onClose}
      onConfirm={onConfirm}
      error={errorMessage}
      dismissOutside
      consequence="Связанный пользователь тоже будет удалён. Название заказчика и прошлые осмотры останутся в журнале. Отменить удаление нельзя."
    >
      <strong>{customer.name}</strong>
      {customer.number && ` · № ${customer.number}`}
    </Removal>
  );
}
