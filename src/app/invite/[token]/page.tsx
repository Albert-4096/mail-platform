import { Link2Off } from "lucide-react";
import { AuthCard } from "@/components/auth-card";
import { getInvitedUser } from "@/lib/invites";
import { InviteForm } from "./invite-form";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invited = await getInvitedUser(token);
  if (!invited) {
    return (
      <AuthCard icon={Link2Off} title="This link has expired" description="Each link works once, for 7 days. Ask Albert for a new one.">
        {null}
      </AuthCard>
    );
  }
  return <InviteForm token={token} name={invited.name} email={invited.email} />;
}
