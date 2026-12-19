export default function ConfirmDialog({
  title, message, confirmText = '确认', onConfirm, onCancel,
}: {
  title: string;
  message: string;
  confirmText?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return <div className="modal-mask" onClick={onCancel}><div className="confirm-dialog" onClick={(e) => e.stopPropagation()}>
    <h3>{title}</h3><p>{message}</p><div className="confirm-actions">
      <button type="button" onClick={onCancel}>取消</button><button type="button" className="danger" onClick={onConfirm}>{confirmText}</button>
    </div>
  </div></div>;
}
