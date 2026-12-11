import * as React from "react";

import { EmailLayout, emailStyles } from "@/components/email/email-layout";

interface MasterKeyProofCodeProps {
  name: string;
  code: string;
}

export function MasterKeyProofCode({ name, code }: MasterKeyProofCodeProps) {
  return (
    <EmailLayout footer="Didn't request this? Nothing changes — your diary stays exactly as it was.">
      <h1 style={emailStyles.heading}>Confirm it&apos;s you</h1>
      <p style={emailStyles.text}>Hey {name},</p>
      <p style={emailStyles.text}>
        Use this verification code to finish the one-time security upgrade for
        your diary:
      </p>
      <div style={{ margin: "24px 0", textAlign: "center" as const }}>
        <span style={emailStyles.codeChip}>{code}</span>
      </div>
      <p style={emailStyles.hint}>This code expires in 15 minutes.</p>
    </EmailLayout>
  );
}
