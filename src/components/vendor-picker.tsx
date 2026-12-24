"use client";

import { useState } from "react";
import type { FormState } from "@/lib/utils";
import { formatMoney } from "@/lib/utils";
import type { VendorOption } from "@/lib/vendor-suggestions";
import { Badge } from "./ui/card";
import { ActionForm } from "./ui/form";
import { inputClass } from "./ui/form-styles";

type Props = {
  action: (state: FormState, data: FormData) => Promise<FormState>;
  vendors: VendorOption[];
  show: { rates: boolean; evaluations: boolean; feedback: boolean };
};

/** One table to compare vendors and pick contacts. Unknown facts say so instead of showing a zero. */
export function VendorPicker({ action, vendors, show }: Props) {
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const needle = filter.trim().toLowerCase();
  const toggle = (id: string, on: boolean) =>
    setPicked((old) => {
      const next = new Set(old);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const matches = (v: VendorOption) =>
    !needle ||
    [v.name, ...v.reasons, ...v.contacts.map((c) => `${c.name} ${c.email}`)]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  const none = <span className="text-muted">None on file</span>;

  return (
    <ActionForm action={action} submit="Draft emails" pendingLabel="Drafting…">
      <label className="block max-w-md">
        <span className="sr-only">Filter vendors</span>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          placeholder="Filter by vendor, skill or contact"
          className={inputClass}
        />
      </label>
      {[...picked].map((id) => (
        <input key={id} type="hidden" name="contact" value={id} />
      ))}
      <div className="relative max-h-[36rem] overflow-auto rounded-lg border border-line">
        <table className="w-full min-w-4xl text-left">
          <caption className="sr-only">Vendor comparison</caption>
          <thead className="sticky top-0 bg-navy-800 text-white">
            <tr>
              <th className="px-3 py-2.5">Vendor and contacts</th>
              <th className="px-3 py-2.5">Trainings</th>
              <th className="px-3 py-2.5">Trainers</th>
              {show.rates && <th className="px-3 py-2.5">Latest quotation</th>}
              {show.feedback && <th className="px-3 py-2.5">Trainer rating</th>}
              {show.evaluations && <th className="px-3 py-2.5">Evaluations</th>}
            </tr>
          </thead>
          <tbody>
            {vendors.map((v) => (
              <tr key={v.id} hidden={!matches(v)} className="border-t border-line align-top">
                <td className="px-3 py-3">
                  <p className="font-bold">
                    {v.name} {v.score > 0 && <Badge tone="good">Suggested</Badge>}
                  </p>
                  {v.reasons.length > 0 && (
                    <p className="text-sm text-muted">{v.reasons.join(". ")}.</p>
                  )}
                  {v.contacts.map((c) => (
                    <label key={c.id} className="mt-1.5 flex cursor-pointer items-start gap-2">
                      <input
                        type="checkbox"
                        checked={picked.has(c.id)}
                        onChange={(e) => toggle(c.id, e.target.checked)}
                        className="mt-0.5 size-5 shrink-0 accent-blue-600"
                      />
                      <span className="break-words">
                        {c.name}{" "}
                        <span className="text-sm text-muted">
                          {c.email}
                          {c.is_primary && v.contacts.length > 1 && ", primary"}
                        </span>
                      </span>
                    </label>
                  ))}
                </td>
                <td className="px-3 py-3">
                  {v.deliveries ? `${v.similarDeliveries} similar, ${v.deliveries} in all` : none}
                </td>
                <td className="px-3 py-3">{v.trainers ? `${v.trainers} on file` : none}</td>
                {show.rates && (
                  <td className="px-3 py-3">
                    {v.quote ? (
                      <>
                        {v.quote.rate
                          ? `${formatMoney(v.quote.rate, v.quote.currency)} per hour`
                          : "No hourly rate"}
                        <span className="block text-sm text-muted">
                          {v.quote.lab ? `Lab ${formatMoney(v.quote.lab, v.quote.currency)}. ` : ""}
                          {v.quote.similar ? "For" : "For another course,"} {v.quote.course}
                        </span>
                      </>
                    ) : (
                      none
                    )}
                  </td>
                )}
                {show.feedback && (
                  <td className="px-3 py-3">
                    {v.trainerScore !== null
                      ? `${v.trainerScore} of 5, ${v.scoredTrainings} rated`
                      : none}
                  </td>
                )}
                {show.evaluations && (
                  <td className="px-3 py-3">
                    {v.evaluations
                      ? `${v.evaluations.approved} of ${v.evaluations.total} approved`
                      : none}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!vendors.some(matches) && (
          <p className="px-3 py-6 text-center text-muted">No vendor matches this filter.</p>
        )}
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 font-bold text-navy-800">Email type</legend>
        <label className="flex cursor-pointer gap-2">
          <input
            type="radio"
            name="mode"
            value="group"
            defaultChecked
            className="mt-1 size-4 accent-blue-600"
          />
          <span>
            Group email{" "}
            <span className="block text-sm text-muted">
              One email with every vendor in BCC, so they cannot see each other.
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer gap-2">
          <input
            type="radio"
            name="mode"
            value="individual"
            className="mt-1 size-4 accent-blue-600"
          />
          <span>
            Individual emails{" "}
            <span className="block text-sm text-muted">
              One email for each contact, addressed by name.
            </span>
          </span>
        </label>
      </fieldset>
      <p aria-live="polite" className="font-bold">
        {picked.size === 0
          ? "No contact selected"
          : `${picked.size} ${picked.size === 1 ? "contact" : "contacts"} selected`}
      </p>
    </ActionForm>
  );
}
