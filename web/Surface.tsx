import { useSyncExternalStore, type ComponentProps } from "react";

const darkMode = window.matchMedia("(prefers-color-scheme: dark)");
function subscribe(update: () => void) {
  darkMode.addEventListener("change", update);
  return () => darkMode.removeEventListener("change", update);
}

// Standalone readers and sign-in follow the device. The workspace has its own preference.
export function Surface({ className, ...props }: ComponentProps<"main">) {
  const dark = useSyncExternalStore(subscribe, () => darkMode.matches);
  return (
    <main
      className={`destiny ${className} ${dark ? "dark" : "light"}`}
      {...props}
    />
  );
}
