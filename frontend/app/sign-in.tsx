"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { CandyButton } from "@/components/ui/candy-button";
import { Stepper } from "@/components/ui/stepper";
import { OtpInput } from "@/components/ui/otp-input";
import {
  ArrowRight,
  Link as LinkIcon,
  Lock,
  Mail,
  Users,
} from "@/components/snap-icons";
import { cn } from "@/lib/utils";
import {
  invitationAccepted,
  invitationPath,
  invitationPreview,
  invitationToken,
  locationInvitation,
} from "../lib/invitations";
import { api, record, string } from "../lib/api";
import {
  Brand,
  Button,
  Field,
  Notice,
  headingClass,
  inputClass,
  mutedClass,
} from "../components/ui";

const wavePaths = Array.from({ length: 20 }, (_, idx) => {
  const spread = idx * 18;
  const xStart = -60 + idx * 14;
  const yStart = 210 + spread * 0.72;
  const cx1 = 180 + idx * 16;
  const cy1 = 235 + spread * 0.95;
  const cx2 = 420 + idx * 12;
  const cy2 = 430 + spread * 0.85;
  const xEnd = 760;
  const yEnd = 520 + spread * 0.9;
  const opacity = Math.max(0.05, 0.34 - idx * 0.013);
  return {
    d: `M ${xStart} ${yStart} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${xEnd} ${yEnd}`,
    opacity,
  };
});

export default function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [invitation, setInvitation] = useState(() => {
    if (typeof window === "undefined") return "";
    return locationInvitation(window.location) ?? "";
  });
  const [preview, setPreview] = useState<{
    token: string;
    value: ReturnType<typeof invitationPreview>;
  } | null>(null);
  const [previewFailure, setPreviewFailure] = useState<{
    token: string;
    message: string;
  } | null>(null);
  const token = invitationToken(invitation);
  const invitationInfo = preview?.token === token ? preview.value : null;
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      api("/invitations/preview", invitationPreview, {
        method: "POST",
        body: { token },
        signal: controller.signal,
      })
        .then((value) => setPreview({ token, value }))
        .catch((failure: unknown) => {
          if (!controller.signal.aborted)
            setPreviewFailure({
              token,
              message:
                failure instanceof Error
                  ? failure.message
                  : "Invitation could not be loaded.",
            });
        });
    }, 250);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [token]);
  const [mode, setMode] = useState<"signin" | "register" | "verify">("signin");
  const [pendingEmail, setPendingEmail] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [infoNotice, setInfoNotice] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function resendCode() {
    setBusy(true);
    setMessage("");
    try {
      await api("/auth/signup/resend", record, {
        method: "POST",
        body: { email: pendingEmail },
      });
      setInfoNotice(`A fresh 6-character code was sent to ${pendingEmail}`);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Failed to resend code.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setInfoNotice("");
    const data = new FormData(event.currentTarget);
    try {
      if (invitation) {
        if (!token || !invitationInfo)
          throw new Error(
            "Paste a valid invitation link or token, and wait for its details to load.",
          );
        let csrf: string | undefined;
        if (mode === "signin")
          csrf = await api(
            "/auth/login",
            (value) => string(record(value).csrf),
            {
              method: "POST",
              body: {
                email: invitationInfo.email,
                password: String(data.get("password")),
              },
            },
          );
        const accepted = await api("/invitations/accept", invitationAccepted, {
          method: "POST",
          ...(csrf ? { csrf } : {}),
          body: {
            token,
            ...(mode === "register"
              ? {
                  name: String(data.get("name")).trim(),
                  password: String(data.get("password")),
                }
              : {}),
          },
        });
        window.history.replaceState(
          null,
          "",
          invitationPath(accepted.workspaceId),
        );
        onSignedIn();
      } else if (mode === "register") {
        const emailVal = String(data.get("email")).toLowerCase().trim();
        const nameVal = String(data.get("name")).trim();
        const passVal = String(data.get("password"));
        await api("/auth/signup/start", record, {
          method: "POST",
          body: { email: emailVal, name: nameVal, password: passVal },
        });
        setPendingEmail(emailVal);
        setVerificationCode("");
        setMode("verify");
        setInfoNotice(`We sent a 6-character verification code to ${emailVal}`);
      } else if (mode === "verify") {
        await api(
          "/auth/signup/verify",
          (value) => string(record(value).csrf),
          {
            method: "POST",
            body: {
              email: pendingEmail,
              code: verificationCode.toUpperCase().trim(),
            },
          },
        );
        onSignedIn();
      } else {
        await api("/auth/login", (value) => string(record(value).csrf), {
          method: "POST",
          body: {
            email: String(data.get("email")),
            password: String(data.get("password")),
          },
        });
        onSignedIn();
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Authentication failed.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="grid min-h-dvh bg-[#f8f9fa] text-zinc-900 lg:grid-cols-2 dark:bg-[#0a0b0e] dark:text-zinc-100">
      <section className="relative hidden min-h-dvh overflow-hidden border-r border-zinc-200/80 bg-[#0c0d10] p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14 dark:border-white/[0.08]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_12%,rgba(255,255,255,0.06),transparent_42%),radial-gradient(circle_at_80%_90%,rgba(21,27,48,0.45),transparent_55%)]"
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 720 760"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[72%] w-full"
        >
          <defs>
            <linearGradient
              id="tantu-wave-stroke"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
              <stop offset="55%" stopColor="#d4d4d8" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#71717a" stopOpacity="0.08" />
            </linearGradient>
          </defs>
          {wavePaths.map((wave, index) => (
            <path
              key={index}
              d={wave.d}
              fill="none"
              stroke="url(#tantu-wave-stroke)"
              strokeWidth="1.1"
              strokeOpacity={wave.opacity}
            />
          ))}
        </svg>

        <Link
          className="relative z-10 inline-flex w-fit items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
          href="/"
          aria-label="tantu home"
        >
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-white/15 bg-white text-[#0c0d10] shadow-xs"
          >
            <svg viewBox="0 0 24 24" fill="none" className="size-5">
              <path
                d="M6 7.5h12M10 4.5v11a4 4 0 0 0 4 4h3M14 4.5V15"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span className="font-[family-name:var(--font-poppins)] text-[20px] font-semibold tracking-[-0.04em] text-white">
            tantu<span className="text-zinc-500">.</span>
          </span>
        </Link>

        <figure className="relative z-10 max-w-md space-y-2.5">
          <blockquote className="text-[15px] leading-relaxed font-normal text-zinc-100">
            “Your work, finally connected. Keep the tasks you commit to right
            beside the ideas that move them forward.”
          </blockquote>
          <figcaption className="text-[12px] font-medium text-zinc-400">
            ~ tantu · Private by default
          </figcaption>
        </figure>
      </section>

      <section className="flex min-h-dvh flex-col justify-between bg-white px-6 py-8 sm:px-12 lg:px-14 dark:bg-[#0a0b0e]">
        <header className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex w-fit items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 lg:hidden"
            aria-label="tantu home"
          >
            <Brand />
          </Link>
        </header>

        <div className="mx-auto my-auto w-full max-w-[380px] py-10">
          <div className="space-y-1.5">
            <h1
              className={`${headingClass} text-[26px] leading-tight tracking-tight`}
            >
              {invitation
                ? "Accept your invitation"
                : mode === "verify"
                  ? "Check your email"
                  : mode === "register"
                    ? "Create your account"
                    : "Sign In or Join Now!"}
            </h1>
            <p className={`text-[13px] leading-relaxed ${mutedClass}`}>
              {invitation
                ? "Sign in or finish creating your account to join your workspace."
                : mode === "verify"
                  ? `Enter the 6-character code sent to ${pendingEmail} to activate your account.`
                  : mode === "register"
                    ? "We'll send a 6-character verification code to confirm your email."
                    : "Sign in to access your tantu workspace."}
            </p>
          </div>

          {mode !== "signin" && !invitation && (
            <Stepper
              orientation="horizontal"
              showDescriptions={false}
              currentStep={mode === "verify" ? 1 : 0}
              steps={[
                { id: "account", title: "Details" },
                { id: "verify", title: "Verification" },
              ]}
              className="mt-6"
            />
          )}

          {invitation && (
            <div className="mt-6 grid gap-2.5">
              {invitationInfo ? (
                <Notice>
                  Invitation to {invitationInfo.workspaceName} for{" "}
                  {invitationInfo.email}. Your role will be{" "}
                  {invitationInfo.role}.
                </Notice>
              ) : (
                <Notice
                  tone={previewFailure?.token === token ? "error" : "neutral"}
                >
                  {previewFailure?.token === token
                    ? previewFailure.message
                    : token
                      ? "Checking invitation…"
                      : "Paste a complete invitation link or token."}
                </Notice>
              )}
              <div className="flex justify-start">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setInvitation("");
                    setMessage("");
                    window.history.replaceState(null, "", "/");
                  }}
                >
                  Continue without invitation
                </Button>
              </div>
            </div>
          )}

          <form onSubmit={submit} className="mt-7 grid gap-4">
            {mode === "verify" ? (
              <>
                <Field label="6-Character Verification Code">
                  <div className="flex justify-center py-2">
                    <OtpInput
                      length={6}
                      type="both"
                      size="md"
                      value={verificationCode}
                      onChange={(val) => setVerificationCode(val.toUpperCase())}
                      autoFocus
                    />
                  </div>
                </Field>
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <CandyButton
                    variant="ghost"
                    size="unstyled"
                    type="button"
                    disabled={busy}
                    onClick={() => void resendCode()}
                    className="font-medium text-zinc-900 underline-offset-4 hover:underline dark:text-zinc-200"
                  >
                    Didn’t receive code? Resend
                  </CandyButton>
                  <CandyButton
                    variant="ghost"
                    size="unstyled"
                    type="button"
                    onClick={() => {
                      setMessage("");
                      setInfoNotice("");
                      setMode("register");
                    }}
                    className="text-zinc-500 underline-offset-4 hover:underline dark:text-zinc-400"
                  >
                    Change email
                  </CandyButton>
                </div>
              </>
            ) : (
              <>
                {mode === "register" && (
                  <Field label="Your name">
                    <div className="relative">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-zinc-400 dark:text-zinc-500"
                      >
                        <Users className="size-4" />
                      </span>
                      <input
                        name="name"
                        required
                        autoComplete="name"
                        maxLength={100}
                        placeholder="Your full name"
                        className={cn(inputClass, "h-10 rounded-xl pl-10")}
                      />
                    </div>
                  </Field>
                )}
                {(mode === "signin" || !invitation) && (
                  <Field label="Email address">
                    <div className="relative">
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-zinc-400 dark:text-zinc-500"
                      >
                        <Mail className="size-4" />
                      </span>
                      <input
                        key={
                          invitation ? (token ?? "invitation") : "normal-signin"
                        }
                        name="email"
                        type="email"
                        defaultValue={invitationInfo?.email ?? ""}
                        readOnly={Boolean(invitation)}
                        required
                        autoComplete="username"
                        maxLength={254}
                        placeholder="you@example.com"
                        className={cn(inputClass, "h-10 rounded-xl pl-10")}
                      />
                    </div>
                  </Field>
                )}
                <Field label="Password">
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-zinc-400 dark:text-zinc-500"
                    >
                      <Lock className="size-4" />
                    </span>
                    <input
                      name="password"
                      type="password"
                      required
                      minLength={mode === "register" ? 12 : 1}
                      autoComplete={
                        mode === "register"
                          ? "new-password"
                          : "current-password"
                      }
                      maxLength={256}
                      placeholder={
                        mode === "register"
                          ? "At least 12 characters"
                          : "Enter your password"
                      }
                      className={cn(inputClass, "h-10 rounded-xl pl-10")}
                    />
                  </div>
                </Field>
                <Field
                  label={
                    <span>
                      Invitation token{" "}
                      <span
                        className={`ml-1 text-[10px] font-normal ${mutedClass}`}
                      >
                        optional
                      </span>
                    </span>
                  }
                >
                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-zinc-400 dark:text-zinc-500"
                    >
                      <LinkIcon className="size-4" />
                    </span>
                    <input
                      name="invitation"
                      value={invitation}
                      onChange={(event) => setInvitation(event.target.value)}
                      autoComplete="off"
                      maxLength={2048}
                      placeholder="Have an invitation? Paste it here"
                      className={cn(inputClass, "h-10 rounded-xl pl-10")}
                    />
                  </div>
                </Field>
              </>
            )}

            {infoNotice && (
              <Notice tone="neutral" role="status">
                {infoNotice}
              </Notice>
            )}
            <Notice tone="error" role="alert">
              {message}
            </Notice>

            <Button
              variant="primary"
              type="submit"
              disabled={busy || Boolean(invitation && !invitationInfo)}
              className="mt-1 h-10 w-full text-[13px]"
            >
              {busy
                ? "Please wait…"
                : invitation
                  ? mode === "signin"
                    ? "Sign in & accept invitation"
                    : "Create account & join"
                  : mode === "verify"
                    ? "Verify & Create Workspace"
                    : mode === "register"
                      ? "Send Verification Code"
                      : "Sign in"}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>

            {mode !== "verify" && (
              <>
                <div className="my-1 flex items-center gap-3">
                  <span className="h-px flex-1 bg-zinc-200 dark:bg-white/10" />
                  <span className="text-[10px] font-medium tracking-wider text-zinc-400 uppercase dark:text-zinc-500">
                    OR
                  </span>
                  <span className="h-px flex-1 bg-zinc-200 dark:bg-white/10" />
                </div>
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => {
                    setMessage("");
                    setInfoNotice("");
                    setMode(mode === "signin" ? "register" : "signin");
                  }}
                  className="h-10 w-full text-[13px]"
                >
                  {mode === "signin"
                    ? "Don’t have an account? Create one"
                    : "Already have an account? Sign in"}
                </Button>
              </>
            )}
          </form>

          <p className={`mt-6 text-[11px] leading-5 ${mutedClass}`}>
            Use Sign in for an existing invited account, or Create one for a new
            invited account. Accept the invitation in Workspace settings. For a
            new installation, ask its operator to create the first account.
          </p>
        </div>
      </section>
    </main>
  );
}
