"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { createDomain, getDomains, type DomainSummary } from "@/actions/domains";
import { createAddress } from "@/actions/addresses";
import { getAddresses, type AddressOption } from "@/actions/mail-queries";
import { createSignInLink, getMe, getPeople, invitePerson, type PersonSummary } from "@/actions/people";
import { PushToggle } from "@/components/push-toggle";

export default function MailSettingsPage() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [people, setPeople] = useState<PersonSummary[]>([]);
  const [personName, setPersonName] = useState("");
  const [personEmail, setPersonEmail] = useState("");
  const [personError, setPersonError] = useState<string | null>(null);
  const [signInLink, setSignInLink] = useState<{ name: string; link: string } | null>(null);

  const [domains, setDomains] = useState<DomainSummary[]>([]);
  const [addresses, setAddresses] = useState<AddressOption[]>([]);

  const [domainHostname, setDomainHostname] = useState("");
  const [domainDisplayName, setDomainDisplayName] = useState("");
  const [domainError, setDomainError] = useState<string | null>(null);

  const [addressDomainId, setAddressDomainId] = useState("");
  const [addressLocalPart, setAddressLocalPart] = useState("");
  const [addressDisplayName, setAddressDisplayName] = useState("");
  const [addressUserId, setAddressUserId] = useState("");
  const [addressIsDefault, setAddressIsDefault] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);

  useEffect(() => {
    void getMe().then((me) => {
      if (!me.isAdmin) return;
      setIsAdmin(true);
      void getDomains().then(setDomains);
      void getPeople().then(setPeople);
    });
  }, []);

  useEffect(() => {
    void getAddresses().then(setAddresses);
  }, []);

  // Falls back to the first domain once the list has loaded, without a
  // setState-in-effect that would cascade the two loads above together.
  const selectedDomainId = addressDomainId || domains[0]?.id || "";

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setPersonError(null);
    try {
      const name = personName.trim();
      const { link } = await invitePerson({ name, email: personEmail.trim() });
      setSignInLink({ name, link });
      setPersonName("");
      setPersonEmail("");
      setPeople(await getPeople());
    } catch {
      setPersonError("Could not add this person. Check that the email is not already in use.");
    }
  }

  async function handleNewLink(person: PersonSummary) {
    const { link } = await createSignInLink({ userId: person.id });
    setSignInLink({ name: person.name, link });
  }

  async function handleAddDomain(e: React.FormEvent) {
    e.preventDefault();
    setDomainError(null);
    try {
      const hostname = domainHostname.trim();
      await createDomain({ hostname, displayName: domainDisplayName.trim() || hostname });
      setDomainHostname("");
      setDomainDisplayName("");
      setDomains(await getDomains());
    } catch (err) {
      setDomainError(err instanceof Error ? err.message : "Failed to add domain.");
    }
  }

  async function handleAddAddress(e: React.FormEvent) {
    e.preventDefault();
    setAddressError(null);
    try {
      const localPart = addressLocalPart.trim();
      await createAddress({
        domainId: selectedDomainId,
        localPart,
        displayName: addressDisplayName.trim() || localPart,
        isDefault: addressIsDefault,
        userId: addressUserId || undefined,
      });
      setAddressLocalPart("");
      setAddressDisplayName("");
      setAddressIsDefault(false);
      setAddresses(await getAddresses());
      setPeople(await getPeople());
    } catch (err) {
      setAddressError(err instanceof Error ? err.message : "Failed to add address.");
    }
  }

  return (
    <div className="flex flex-1 flex-col overflow-y-auto bg-muted/20 p-6">
      <div className="mb-6 flex items-center gap-3">
        <Link href="/mail" aria-label="Back to mail" className="text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-5" />
        </Link>
        <h1 className="text-xl font-semibold text-foreground">Mail settings</h1>
      </div>

      <div className="grid max-w-3xl gap-6 md:grid-cols-2">
        <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-sm">
          <h2 className="text-sm font-semibold">Notifications</h2>
          <PushToggle />
        </section>

        {isAdmin && <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-sm">
          <h2 className="text-sm font-semibold">People</h2>
          <ul className="divide-y divide-border text-sm">
            {people.map((p, i) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground">{p.name}</span>
                  <span className="block truncate text-muted-foreground">{p.email}{!p.isActive && " · not signed in yet"}</span>
                  <span className="block text-xs break-words text-muted-foreground">{p.addresses.join(", ")}</span>
                </span>
                {i > 0 && (
                  <Button size="sm" variant="outline" onClick={() => void handleNewLink(p)}>New sign-in link</Button>
                )}
              </li>
            ))}
          </ul>
          {signInLink && (
            <div role="status" className="space-y-2 rounded-lg bg-muted p-3 text-sm">
              <p>Send this link to {signInLink.name}. It works once, for 7 days, and sets a new password and authenticator.</p>
              <p className="font-mono text-xs break-all select-all">{signInLink.link}</p>
              <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(signInLink.link)}>Copy link</Button>
            </div>
          )}
          <form onSubmit={(e) => void handleInvite(e)} aria-label="Add person" className="space-y-3 border-t border-border pt-4">
            <div className="space-y-2">
              <Label htmlFor="person-name">Name</Label>
              <Input id="person-name" value={personName} onChange={(e) => setPersonName(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="person-email">Email they sign in with</Label>
              <Input id="person-email" type="email" value={personEmail} onChange={(e) => setPersonEmail(e.target.value)} required />
            </div>
            {personError && <p role="alert" className="text-sm text-destructive">{personError}</p>}
            <Button type="submit" size="sm">Add person</Button>
          </form>
        </section>}

        {isAdmin && <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-sm">
          <h2 className="text-sm font-semibold">Domains</h2>
          <ul className="divide-y divide-border text-sm">
            {domains.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <span className="font-medium text-foreground">{d.hostname}</span>
                <span className="truncate text-muted-foreground">{d.displayName}</span>
              </li>
            ))}
          </ul>
          <form onSubmit={(e) => void handleAddDomain(e)} aria-label="Add domain" className="space-y-3 border-t border-border pt-4">
            <div className="space-y-2">
              <Label htmlFor="hostname">Hostname</Label>
              <Input
                id="hostname"
                aria-label="Hostname"
                value={domainHostname}
                onChange={(e) => setDomainHostname(e.target.value)}
                placeholder="alberyt.xyz"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="domain-display-name">Display name</Label>
              <Input
                id="domain-display-name"
                aria-label="Domain display name"
                value={domainDisplayName}
                onChange={(e) => setDomainDisplayName(e.target.value)}
                placeholder="Alberyt"
              />
            </div>
            {domainError && <p role="alert" className="text-sm text-destructive">{domainError}</p>}
            <Button type="submit" size="sm">Add domain</Button>
          </form>
        </section>}

        <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-sm">
          <h2 className="text-sm font-semibold">Addresses</h2>
          <ul className="divide-y divide-border text-sm">
            {addresses.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <span className="truncate font-medium text-foreground">{a.localPart}@{a.hostname}</span>
                <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                  {a.displayName}
                  {a.isDefault && (
                    <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">Default</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {isAdmin && <form onSubmit={(e) => void handleAddAddress(e)} aria-label="Add address" className="space-y-3 border-t border-border pt-4">
            <div className="space-y-2">
              <Label htmlFor="address-domain">Domain</Label>
              <Select
                id="address-domain"
                aria-label="Domain"
                value={selectedDomainId}
                onChange={(e) => setAddressDomainId(e.target.value)}
                className="h-10"
                required
              >
                <option value="" disabled>Select a domain</option>
                {domains.map((d) => (
                  <option key={d.id} value={d.id}>{d.hostname}</option>
                ))}
              </Select>
            </div>
            {people.length > 1 && (
              <div className="space-y-2">
                <Label htmlFor="address-user">Whose mailbox</Label>
                <Select id="address-user" value={addressUserId} onChange={(e) => setAddressUserId(e.target.value)} className="h-10">
                  {people.map((p, i) => (
                    <option key={p.id} value={i === 0 ? "" : p.id}>{p.name}</option>
                  ))}
                </Select>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="local-part">Local part</Label>
              <Input
                id="local-part"
                aria-label="Local part"
                value={addressLocalPart}
                onChange={(e) => setAddressLocalPart(e.target.value)}
                placeholder="albert"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="address-display-name">Display name</Label>
              <Input
                id="address-display-name"
                aria-label="Address display name"
                value={addressDisplayName}
                onChange={(e) => setAddressDisplayName(e.target.value)}
                placeholder="Albert"
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={addressIsDefault}
                onChange={(e) => setAddressIsDefault(e.target.checked)}
              />
              Make default send-as address
            </label>
            {addressError && <p role="alert" className="text-sm text-destructive">{addressError}</p>}
            <Button type="submit" size="sm" disabled={!selectedDomainId}>Add address</Button>
          </form>}
        </section>
      </div>
    </div>
  );
}
