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

export default function MailSettingsPage() {
  const [domains, setDomains] = useState<DomainSummary[]>([]);
  const [addresses, setAddresses] = useState<AddressOption[]>([]);

  const [domainHostname, setDomainHostname] = useState("");
  const [domainDisplayName, setDomainDisplayName] = useState("");
  const [domainError, setDomainError] = useState<string | null>(null);

  const [addressDomainId, setAddressDomainId] = useState("");
  const [addressLocalPart, setAddressLocalPart] = useState("");
  const [addressDisplayName, setAddressDisplayName] = useState("");
  const [addressIsDefault, setAddressIsDefault] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);

  useEffect(() => {
    void getDomains().then(setDomains);
  }, []);

  useEffect(() => {
    void getAddresses().then(setAddresses);
  }, []);

  // Falls back to the first domain once the list has loaded, without a
  // setState-in-effect that would cascade the two loads above together.
  const selectedDomainId = addressDomainId || domains[0]?.id || "";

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
      });
      setAddressLocalPart("");
      setAddressDisplayName("");
      setAddressIsDefault(false);
      setAddresses(await getAddresses());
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
        </section>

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
          <form onSubmit={(e) => void handleAddAddress(e)} aria-label="Add address" className="space-y-3 border-t border-border pt-4">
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
          </form>
        </section>
      </div>
    </div>
  );
}
