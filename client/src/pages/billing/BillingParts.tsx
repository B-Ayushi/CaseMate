import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import {
  Alert,
  Button,
  SelectField,
  TextAreaField,
  TextField,
  TextLink,
} from '../../components/ui';
import { Modal } from '../../components/Modal';
import {
  amountForMinutes,
  invoiceStatusLabels,
  useRate,
  useSaveTimeEntry,
  type InvoiceDisplayStatus,
  type TimeEntry,
} from '../../features/billing/api';
import { useCases } from '../../features/cases/api';
import { cx } from '../../lib/cx';
import { todayIst } from '../../lib/dates';
import { applyServerErrors } from '../../lib/forms';
import { formatPaise, paiseToRupeesInput, rupeesToPaise } from '../../lib/money';
import {
  MAX_CUSTOM_RATE_PAISE,
  timeEntryFormSchema,
  timeTotalMinutes,
  type TimeEntryForm,
} from '../../lib/validation';

const pillStyles: Record<InvoiceDisplayStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-800 ring-slate-300',
  SENT: 'bg-sky-50 text-sky-800 ring-sky-200',
  PAID: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  OVERDUE: 'bg-red-50 text-red-800 ring-red-200',
};

export function InvoiceStatusPill({ status }: { status: InvoiceDisplayStatus }) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset',
        pillStyles[status],
      )}
    >
      {invoiceStatusLabels[status]}
    </span>
  );
}

type DefaultRate =
  | { status: 'no-case' | 'loading' | 'error' }
  | { status: 'ready'; ratePaise: number; source: string };

// The rate an entry gets when no custom rate is typed, and where it comes from: the
// case's current rate (the client's own, else the lawyer's default). An existing entry
// that was at the case's rate keeps the rate it was logged at.
function useDefaultRate(caseId: string, storedRate: number | undefined): DefaultRate {
  const rate = useRate(storedRate === undefined ? caseId : '');
  if (storedRate !== undefined) {
    return { status: 'ready', ratePaise: storedRate, source: 'the rate when this time was logged' };
  }
  if (!caseId) return { status: 'no-case' };
  if (rate.isPending) return { status: 'loading' };
  if (rate.isError) return { status: 'error' };
  return {
    status: 'ready',
    ratePaise: rate.data.ratePaise,
    source: rate.data.source === 'client' ? `${rate.data.clientName}'s rate` : 'your default rate',
  };
}

function DefaultRateText({ rate }: { rate: DefaultRate }) {
  switch (rate.status) {
    case 'no-case':
      return <>Choose a case to see the rate.</>;
    case 'loading':
      return <>Looking up the rate…</>;
    case 'error':
      return <span className="text-red-700">Could not look up the rate for this case.</span>;
    case 'ready':
      return (
        <>
          <span className="font-medium text-slate-900">{formatPaise(rate.ratePaise)} an hour</span>{' '}
          ({rate.source})
        </>
      );
  }
}

const radioClass =
  'mt-0.5 h-4 w-4 shrink-0 border-slate-400 text-indigo-700 focus:ring-2 focus:ring-indigo-600';
const optionClass =
  'rounded-lg border border-slate-200 p-3 has-[:checked]:border-indigo-300 has-[:checked]:bg-indigo-50/60';

// "Log time" and "Edit time" in one dialog. The rate is the case's default (see
// useDefaultRate) or one typed for this entry. The amount shown is a preview; the server
// works out the stored amount itself.
export function TimeEntryDialog({
  entry,
  caseId: presetCaseId,
  onClose,
}: {
  entry?: TimeEntry;
  caseId?: string;
  onClose: () => void;
}) {
  const cases = useCases('ACTIVE', '');
  const save = useSaveTimeEntry();
  const [formError, setFormError] = useState<string | null>(null);
  const defaultRateId = useId();
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<TimeEntryForm>({
    resolver: zodResolver(timeEntryFormSchema),
    defaultValues: entry
      ? {
          caseId: entry.case.id,
          workDate: entry.workDate,
          hours: String(Math.floor(entry.minutes / 60)),
          minutes: String(entry.minutes % 60),
          description: entry.description,
          rateChoice: entry.rateIsCustom ? 'custom' : 'default',
          customRate: entry.rateIsCustom ? paiseToRupeesInput(entry.ratePaise) : '',
        }
      : {
          caseId: presetCaseId ?? '',
          workDate: todayIst(),
          hours: '',
          minutes: '',
          description: '',
          rateChoice: 'default',
          customRate: '',
        },
  });
  const values = useWatch({ control });
  const minutes = timeTotalMinutes({ hours: values.hours ?? '', minutes: values.minutes ?? '' });
  const defaultRate = useDefaultRate(
    values.caseId ?? '',
    entry && !entry.rateIsCustom ? entry.ratePaise : undefined,
  );
  const custom = values.rateChoice === 'custom';
  const typedRate = rupeesToPaise(values.customRate ?? '');
  // The rate behind the amount preview, or null while there is none to show.
  const ratePaise = custom
    ? typedRate !== null && typedRate >= 1 && typedRate <= MAX_CUSTOM_RATE_PAISE
      ? typedRate
      : null
    : defaultRate.status === 'ready'
      ? defaultRate.ratePaise
      : null;

  return (
    <Modal title={entry ? 'Edit time' : 'Log time'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={handleSubmit(async (v) => {
          setFormError(null);
          try {
            await save.mutateAsync({
              id: entry?.id,
              caseId: v.caseId,
              body: {
                workDate: v.workDate,
                minutes: timeTotalMinutes(v),
                description: v.description,
                customRatePaise: v.rateChoice === 'custom' ? rupeesToPaise(v.customRate) : null,
              },
            });
            onClose();
          } catch (error) {
            setFormError(applyServerErrors(error, setError, { customRatePaise: 'customRate' }));
          }
        })}
      >
        {formError && <Alert>{formError}</Alert>}
        {entry ? (
          <p className="text-sm text-slate-700">
            Case: <span className="font-medium text-slate-900">{entry.case.title}</span> (
            {entry.case.client.name})
          </p>
        ) : presetCaseId ? (
          // Opened from a case page: the case is fixed (a dropdown would reset to empty
          // while the case list is still loading).
          <p className="text-sm text-slate-700">
            Case:{' '}
            <span className="font-medium text-slate-900">
              {cases.data?.find((c) => c.id === presetCaseId)?.title ?? 'This case'}
            </span>
          </p>
        ) : (
          <SelectField label="Case" required error={errors.caseId?.message} {...register('caseId')}>
            <option value="">{cases.isPending ? 'Loading cases…' : 'Choose a case'}</option>
            {cases.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} ({c.caseNumber}) · {c.client.name}
              </option>
            ))}
          </SelectField>
        )}
        {cases.isError && <Alert>Could not load your cases.</Alert>}
        {!entry && cases.data?.length === 0 && (
          <p className="text-sm text-slate-600">
            You have no open cases. <TextLink to="/cases/new">Add a case</TextLink> first.
          </p>
        )}
        <TextField
          label="Date"
          type="date"
          required
          max={todayIst()}
          error={errors.workDate?.message}
          {...register('workDate')}
        />
        <fieldset>
          <legend className="text-sm font-medium text-slate-800">Time spent</legend>
          <div className="mt-1 grid max-w-xs grid-cols-2 gap-3">
            <TextField
              label="Hours"
              inputMode="numeric"
              error={errors.hours?.message}
              {...register('hours')}
            />
            <TextField
              label="Minutes"
              inputMode="numeric"
              error={errors.minutes?.message}
              {...register('minutes')}
            />
          </div>
        </fieldset>
        <TextAreaField
          label="Work done"
          required
          hint="Shown on the invoice, for example Drafting the written statement"
          error={errors.description?.message}
          {...register('description')}
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-800">Hourly rate</legend>
          <div className={optionClass}>
            <label className="flex items-start gap-3 text-sm font-medium text-slate-900">
              <input
                type="radio"
                value="default"
                aria-describedby={defaultRateId}
                className={radioClass}
                {...register('rateChoice')}
              />
              Use default rate
            </label>
            <p id={defaultRateId} className="mt-1 pl-7 text-sm text-slate-700">
              <DefaultRateText rate={defaultRate} />
            </p>
          </div>
          <div className={optionClass}>
            <label className="flex items-start gap-3 text-sm font-medium text-slate-900">
              <input
                type="radio"
                value="custom"
                className={radioClass}
                {...register('rateChoice')}
              />
              Custom rate for this entry
            </label>
            {custom && (
              <div className="mt-2 max-w-xs pl-7">
                <TextField
                  label="Rate (₹ per hour)"
                  inputMode="decimal"
                  autoComplete="off"
                  required
                  hint="Up to ₹1,00,000, for example 2500 or 2,500.50"
                  error={errors.customRate?.message}
                  {...register('customRate')}
                />
              </div>
            )}
          </div>
        </fieldset>
        <div
          className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm"
          role="status"
          aria-live="polite"
        >
          <p className="text-slate-700">
            Amount:{' '}
            <span className="text-base font-semibold text-slate-900">
              {ratePaise === null ? '–' : formatPaise(amountForMinutes(minutes, ratePaise))}
            </span>
          </p>
          {custom && ratePaise === null && (
            <p className="mt-0.5 text-slate-600">Enter a rate to see the amount.</p>
          )}
          {!custom && ratePaise === 0 && !entry && (
            <p className="mt-1 text-amber-800">
              The rate is ₹0. Set a default in{' '}
              <TextLink to="/settings">Settings → Billing</TextLink>, give this client an hourly
              rate, or use a custom rate.
            </p>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : entry ? 'Save changes' : 'Log time'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
