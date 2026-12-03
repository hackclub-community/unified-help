import type { Metadata } from "next";
import "./globals.css";
import Header from "./ui/header";
import { Toast } from "@heroui/react";
import { HammerIcon } from "lucide-react";

export const metadata: Metadata = {
  title: {
    template: "%s | Unified Help",
    default: "Unified Help",
  },
  description: "All your Hack Club support tickets, under one roof",
  metadataBase: new URL(process.env["BETTER_AUTH_URL"] ?? "http://localhost:3000"), // i should probably rename this env var
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      data-theme="dark"
      className={`h-full antialiased`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(() => {
              try {
                const theme = localStorage.getItem("heroui-theme") || "dark";
                document.documentElement.classList.remove("light", "dark");
                document.documentElement.classList.add(theme);
                document.documentElement.dataset.theme = theme;
              } catch {}
            })();`,
          }}
        />
      </head>
      <Toast.Provider placement="top" />
      <body className="min-h-full flex flex-col overflow-x-hidden bg-background text-foreground">
        <div className="flex flex-col h-screen">
          {children}
        </div>
      </body>
    </html>
  );
}
