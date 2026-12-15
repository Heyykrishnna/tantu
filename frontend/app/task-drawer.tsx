import {
  useEffect,
  useCallback,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { motion } from "motion/react";
import { useUiMotion } from "../lib/use-ui-motion";

export default function TaskDrawer({
  open = true,
  instant = false,
  children,
  onClose,
  onExited,
}: {
  open?: boolean;
  instant?: boolean;
  children: ReactNode;
  onClose: (instant?: boolean) => void;
  onExited?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const exitedRef = useRef(false);
  const reduced = useUiMotion() || instant;

  const finishExit = useCallback(() => {
    if (exitedRef.current) return;
    exitedRef.current = true;
    const dialog = ref.current;
    if (dialog?.open) dialog.close();
    onExited?.();
  }, [onExited]);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!dialog.open) dialog.showModal();
    dialog
      .querySelector<HTMLInputElement>('input[name="title"]:placeholder-shown')
      ?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    if (open) {
      exitedRef.current = false;
    } else if (reduced) {
      finishExit();
    }
  }, [open, reduced, finishExit]);

  return (
    <dialog
      ref={ref}
      aria-label="Task details"
      onCancel={(event) => {
        event.preventDefault();
        onClose(true);
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-inherit backdrop:bg-transparent sm:p-3"
    >
      <motion.div
        aria-hidden="true"
        onClick={() => onClose()}
        initial={reduced ? false : { opacity: 0 }}
        animate={{ opacity: open ? 1 : 0 }}
        transition={
          reduced
            ? { duration: 0 }
            : {
                duration: open ? 0.22 : 0.16,
                ease: [0.22, 1, 0.36, 1],
              }
        }
        className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
      />
      <motion.div
        initial={reduced ? false : { x: "100%", opacity: 0.96 }}
        animate={{
          x: open ? 0 : "100%",
          opacity: open ? 1 : 0.96,
        }}
        transition={
          reduced
            ? { duration: 0 }
            : { duration: open ? 0.28 : 0.2, ease: [0.32, 0.72, 0, 1] }
        }
        onAnimationComplete={() => {
          if (!open) finishExit();
        }}
        className="relative z-10 ml-auto h-full w-full max-w-[540px] overflow-x-hidden overflow-y-auto overscroll-contain border border-line-strong bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl dark:bg-[#121214]"
      >
        {children}
      </motion.div>
    </dialog>
  );
}
