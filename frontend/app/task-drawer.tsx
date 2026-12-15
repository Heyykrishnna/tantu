import { useLayoutEffect, useRef, type ReactNode } from "react";

export default function TaskDrawer({
  children,
  onClose,
}: {
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    dialog
      .querySelector<HTMLInputElement>('input[name="title"]:placeholder-shown')
      ?.focus();
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Task details"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-inherit backdrop:bg-black/55 backdrop:backdrop-blur-xs sm:p-3"
    >
      <div className="ml-auto h-full w-full max-w-[540px] overflow-y-auto overscroll-contain border border-line-strong bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl dark:bg-[#121214]">
        {children}
      </div>
    </dialog>
  );
}
