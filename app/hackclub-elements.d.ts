import type React from "react";

type HcElementProps = React.HTMLAttributes<HTMLElement> &
  Record<string, unknown>;

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "hc-nav": HcElementProps;
      "hc-button": HcElementProps;
      "hc-kicker": HcElementProps;
      "hc-heading": HcElementProps;
      "hc-gradient-text": HcElementProps;
      "hc-grid-paper": HcElementProps;
      "hc-footer": HcElementProps;
      "hc-footer-column": HcElementProps;
    }
  }
}
