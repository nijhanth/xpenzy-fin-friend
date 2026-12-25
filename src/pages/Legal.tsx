import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FinanceLogo } from '@/components/ui/finance-logo';

// TODO: Confirm this mailbox is active before publishing to production.
export const LEGAL_CONTACT_EMAIL = 'support@xpenzy.in';
export const LEGAL_LAST_UPDATED = '18 December 2026';
export const PRIVACY_LAST_UPDATED = '25 December 2026';

export type LegalPageType = 'privacy' | 'terms' | 'refund';

type Section = {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
};

export const legalPages: Record<LegalPageType, { title: string; intro: string; sections: Section[] }> = {
  privacy: {
    title: 'Privacy Policy',
    intro:
      'This Privacy Policy explains what information Xpenzy collects, why it is collected, and the choices you have. Xpenzy is a personal finance workspace available at xpenzy.in.',
    sections: [
      {
        title: '1. Information we collect',
        bullets: [
          'Account information: your name, email address, and authentication information needed to create and secure your account.',
          'Finance information you choose to enter: expenses, income, budgets, savings goals, investments, accounts or wallets you track, notes, reminders, categories, dates, amounts, and payment modes.',
          'AI assistant information: your chat messages, questions, and the finance summaries or recent records needed to answer you when you use AI features.',
          'Technical information: basic device, browser, app, security, and diagnostic information needed to operate, protect, and improve Xpenzy.',
          'Visitor analytics: when you visit a public Xpenzy page, we automatically record the page, visit source (such as Instagram, YouTube, Google, or direct), approximate city/region/country from our hosting provider, device type, operating system, browser, and time, so we can understand which links bring visitors. We do not store your IP address for this, and it is not linked to your name, email, or finance data unless you separately sign up or give your email with consent.',
          'Subscription information: your plan, plan status, and expiry information. Card or bank payment details are handled by the payment provider, if payments are enabled, and are not stored by Xpenzy.',
        ],
      },
      {
        title: '2. How we use your information',
        bullets: [
          'To provide your account and the Xpenzy finance workspace.',
          'To save and sync the records you create and show your budgets, reports, goals, and insights.',
          'To operate AI features you choose to use.',
          'To manage free and paid plan limits and subscription status.',
          'To protect accounts, prevent misuse, fix errors, and improve reliability.',
          'To send important account, security, subscription, or service messages.',
        ],
      },
      {
        title: '3. Admin access to finance data',
        paragraphs: [
          'The Xpenzy admin panel is designed to show account administration information such as a user’s name, email address, and plan. It does not show the user’s finance entries, such as expenses, income, budgets, savings, investments, or notes.',
          'We do not sell your personal information or finance data.',
        ],
      },
      {
        title: '4. AI features',
        paragraphs: [
          'When you use the AI assistant, your question, relevant recent chat context, finance summaries, and relevant recent records may be sent to the configured Gemini API to generate a response. If you attach a payment screenshot or record a voice message, it may be sent to Gemini to read or transcribe it. Xpenzy does not store that screenshot or recording; extracted transaction details are saved only after you review and confirm them.',
          'If AI personalisation or memory is enabled, Xpenzy may store a limited number of stable, non-sensitive preferences in your account for future chats. You can turn memory off or clear saved memories in Settings where that option is available. Your chats are not used by Xpenzy to train Gemini.',
          'AI responses can be wrong. Please check amounts, dates, categories, and other details before confirming or acting on them.',
        ],
      },
      {
        title: '5. Service providers',
        paragraphs: [
          'Xpenzy uses service providers to operate the product, including Supabase for authentication, database, and related backend services, Google Gemini for AI features when you use them, and advertising partners such as Google AdSense if ads are enabled. These providers process information only as needed to provide their services to Xpenzy, subject to their own terms and privacy practices.',
          'We may disclose information if required by law, to protect users or Xpenzy, or in connection with a business transfer, subject to applicable law.',
        ],
      },
      {
        title: '6. Security',
        paragraphs: [
          'We use account authentication, access controls, row-level security policies, and other reasonable technical and organisational measures to protect your information. No online service can guarantee complete security, so please use a strong, unique password and keep your login details private.',
          'Xpenzy is a tracking tool. It does not connect to your bank unless a feature clearly says so, and you should never enter full bank account numbers, card numbers, PINs, passwords, or one-time codes into notes or finance records.',
        ],
      },
      {
        title: '7. Your choices and rights',
        bullets: [
          'Access and update your account and finance records in the app.',
          'Export your data using the export feature where available.',
          'Delete finance data using the reset or delete options where available.',
          'Turn off or clear AI memory where that option is available.',
          'Ask us to correct or delete your personal information, withdraw consent where processing is based on consent, or raise a privacy grievance by contacting us.',
        ],
        paragraphs: [
          'Some information may need to be kept for legal, security, accounting, or dispute purposes even after a deletion request. We will explain if an exception applies.',
        ],
      },
      {
        title: '8. Data retention',
        paragraphs: [
          'We keep account and finance information while your account is active or as needed to provide Xpenzy. When you delete data or close your account, we will delete or anonymise information within a reasonable period, except where retention is required for legal, security, accounting, or legitimate business purposes. Backup copies may remain for a limited period before they are overwritten.',
        ],
      },
      {
        title: '9. Children',
        paragraphs: [
          'Xpenzy is intended for users who are at least 18 years old, or who use it with the consent and supervision of a parent or lawful guardian where permitted by law.',
        ],
      },
      {
        title: '10. Cookies, local storage, and advertising',
        paragraphs: [
          'Xpenzy may use cookies, local storage, and similar technologies that are needed for sign-in, security, preferences, offline or installable app features, and basic operation. You can control cookies through your browser settings, but disabling essential storage may stop parts of Xpenzy from working.',
          'The free plan may show ads and clearly labelled sponsored or affiliate offers. Third-party vendors, including Google, may use cookies, web beacons, IP addresses, or similar identifiers to serve ads, limit how often an ad is shown, measure ad performance, and — where you have consented or the law allows — personalise ads based on your visits to Xpenzy and other websites or apps.',
          'Google’s use of advertising cookies enables it and its partners to serve ads based on your visit to Xpenzy and/or other sites on the internet. You can opt out of personalised advertising by visiting Google Ads Settings (adssettings.google.com). You can also opt out of some third-party vendors’ use of cookies for personalised advertising by visiting aboutads.info. Where consent is required, we will ask for it before using cookies for personalised advertising, and you can withdraw that consent.',
          'Your finance entries — expenses, income, budgets, savings, investments, and notes — are not sold, and are not shared with advertisers to target ads. Sponsored or affiliate links are labelled as such; if you choose to open an account or buy a product through one, Xpenzy may earn a commission at no extra cost to you, and that provider’s own terms and privacy policy will apply.',
        ],
      },
      {
        title: '11. Changes to this policy',
        paragraphs: [
          'We may update this Privacy Policy when Xpenzy, our service providers, or legal requirements change. The updated version will be posted on this page with a new “Last updated” date. Material changes may also be communicated in the app or by email.',
        ],
      },
      {
        title: '12. Contact and grievances',
        paragraphs: [
          `For privacy questions, correction or deletion requests, or grievances, contact Xpenzy at ${LEGAL_CONTACT_EMAIL}. Please include the email address linked to your account so we can identify and respond to your request.`,
        ],
      },
    ],
  },
  terms: {
    title: 'Terms & Conditions',
    intro:
      'These Terms & Conditions govern your use of Xpenzy, the personal finance workspace available at xpenzy.in. By creating an account or using Xpenzy, you agree to these terms and our Privacy Policy.',
    sections: [
      {
        title: '1. The service',
        paragraphs: [
          'Xpenzy helps you record and organise personal finance information such as expenses, income, budgets, savings goals, investments, notes, reminders, and reports. Features may change, be added, or be removed over time.',
          'Xpenzy is not a bank, payment service, investment adviser, tax adviser, or accounting firm. It does not hold your money, connect to your bank unless a feature clearly says so, execute payments, or buy or sell investments for you.',
        ],
      },
      {
        title: '2. Eligibility and your account',
        bullets: [
          'You must be at least 18 years old, or use Xpenzy with parent or lawful guardian consent and supervision where permitted by law.',
          'You must provide accurate account information and keep it up to date.',
          'You are responsible for keeping your password and devices secure and for activity under your account.',
          'Tell us promptly if you believe your account has been accessed without permission.',
        ],
      },
      {
        title: '3. Your data and responsibilities',
        paragraphs: [
          'You own the finance information you enter. You give Xpenzy permission to store, process, display, and transmit that information only as needed to operate and improve the service for you, as described in the Privacy Policy.',
          'You are responsible for the accuracy of records you enter or confirm. Xpenzy reports and insights depend on the data provided and may be incomplete or incorrect if records are missing or wrong.',
          'Do not enter full bank account numbers, card numbers, PINs, passwords, one-time codes, or another person’s private information into Xpenzy.',
        ],
      },
      {
        title: '4. Acceptable use',
        bullets: [
          'Do not use Xpenzy for unlawful, fraudulent, harmful, or abusive activity.',
          'Do not try to access another user’s account or data.',
          'Do not interfere with, overload, reverse engineer, scrape, or bypass security or plan limits in Xpenzy, except where applicable law clearly permits it.',
          'Do not upload malicious code or content that infringes another person’s rights.',
        ],
      },
      {
        title: '5. Free and paid plans',
        paragraphs: [
          'Xpenzy may offer a free plan with limits and paid plans such as Standard or Premium with additional limits or features. The plan name, price, billing period, features, limits, and expiry shown at the time of purchase form part of your purchase terms.',
          'We may change plan features, limits, or prices for future purchases or renewals. Changes will not reduce a paid period you have already paid for, except where a feature must be changed for legal, security, or technical reasons.',
          'Paid access remains available until the expiry date shown for your plan. After expiry, your account may move to the free plan and free-plan limits may apply.',
        ],
      },
      {
        title: '6. Payments, cancellation, and refunds',
        paragraphs: [
          'Payments, cancellation, expiry, and refunds are governed by our Refund & Cancellation Policy. Please read it before paying. In summary, payments are final and refunds are not provided, except where required by law or for a duplicate, incorrect, or unactivated charge as described in that policy.',
        ],
      },
      {
        title: '7. AI features',
        paragraphs: [
          'AI features may generate summaries, suggestions, categories, or draft records. AI output can be inaccurate or incomplete and is not financial, investment, tax, or legal advice. You must review and confirm AI-created or AI-edited records before they are saved, and you remain responsible for decisions you make.',
        ],
      },
      {
        title: '8. Intellectual property',
        paragraphs: [
          'Xpenzy, including its software, design, branding, and content provided by us, is owned by Xpenzy or its licensors. These terms do not transfer ownership of Xpenzy to you. You may use Xpenzy only as permitted by these terms and applicable law.',
        ],
      },
      {
        title: '9. Availability and changes',
        paragraphs: [
          'We aim to keep Xpenzy available and reliable, but we do not guarantee uninterrupted or error-free access. Maintenance, updates, provider outages, or events outside our control may affect the service.',
          'We may update these terms. The updated version will be posted on this page with a new “Last updated” date. If a change is material, we may notify you in the app or by email. Continuing to use Xpenzy after the change takes effect means you accept the updated terms.',
        ],
      },
      {
        title: '10. Suspension and termination',
        paragraphs: [
          'You may stop using Xpenzy at any time and may request account deletion by contacting us. We may suspend or terminate access if you materially breach these terms, misuse the service, create a security or legal risk, or where required by law. Where reasonable, we will give notice and an opportunity to export your data.',
        ],
      },
      {
        title: '11. Disclaimer and liability',
        paragraphs: [
          'Xpenzy is provided on an “as available” basis to the extent permitted by law. We do not guarantee that reports, calculations, reminders, AI responses, or insights will always be accurate, complete, or suitable for your decisions.',
          'To the extent permitted by law, Xpenzy will not be liable for indirect, incidental, special, or consequential losses, or for loss of profits, data, or opportunities arising from use of the service. Nothing in these terms limits liability that cannot legally be limited, or your rights under applicable consumer law.',
        ],
      },
      {
        title: '12. Governing law and contact',
        paragraphs: [
          `These terms are governed by the laws of India. For questions or grievances about these terms, contact Xpenzy at ${LEGAL_CONTACT_EMAIL}.`,
        ],
      },
    ],
  },
  refund: {
    title: 'Refund & Cancellation Policy',
    intro:
      'This policy applies to paid Xpenzy plans purchased through xpenzy.in or the Xpenzy app. Please read it carefully before making a payment.',
    sections: [
      {
        title: '1. No refunds',
        paragraphs: [
          'All payments for Xpenzy paid plans are final. We do not provide refunds if you change your mind, do not use the paid features, forget to cancel a renewal where auto-renewal is enabled, or stop using Xpenzy before your paid period expires.',
          'Please check the plan, price, billing period, features, and limits carefully before you pay.',
        ],
      },
      {
        title: '2. Premium remains active until expiry',
        paragraphs: [
          'Once a paid plan is successfully activated, it will remain available until its expiry date, even if you cancel or choose not to renew. After the expiry date, paid access will end and your account may move to the free plan, where free-plan limits may apply.',
          'Cancelling does not create a refund or partial-period credit.',
        ],
      },
      {
        title: '3. Cancellation and renewal',
        bullets: [
          'If your plan is a one-time paid period, it will simply expire at the end of that period unless you purchase again.',
          'If auto-renewal is enabled for your purchase, you may cancel future renewal through the method shown in your account or payment confirmation. Cancellation stops future renewal charges but does not refund the current paid period.',
          'To avoid a renewal charge, cancel before the renewal date and keep your cancellation confirmation.',
        ],
      },
      {
        title: '4. Limited exceptions',
        paragraphs: [
          'The no-refund rule does not apply where a refund is required by applicable law. We will also review and correct a duplicate charge, an incorrect charge caused by Xpenzy or its payment provider, or a successful payment where the paid plan was not activated and cannot be activated.',
          'For an exception request, contact us promptly with your account email, payment date, amount, and transaction reference. If approved, the refund will normally be sent to the original payment method. Bank or payment-provider processing times may vary.',
        ],
      },
      {
        title: '5. Failed or pending payments',
        paragraphs: [
          'If a payment fails or remains pending, paid access may not start until the payment provider confirms success. If money was debited but the plan is not activated, contact us with the transaction reference so we can check the payment status.',
        ],
      },
      {
        title: '6. Account closure',
        paragraphs: [
          'Closing or deleting your account before a paid period expires does not create a refund. Export any data you need before requesting account deletion.',
        ],
      },
      {
        title: '7. Contact',
        paragraphs: [
          `For payment, cancellation, expiry, or exception requests, contact Xpenzy at ${LEGAL_CONTACT_EMAIL}. Please use the email address linked to your Xpenzy account and include your transaction reference where available. Do not send card numbers, PINs, passwords, or one-time codes.`,
        ],
      },
    ],
  },
};

const legalLinks: { type: LegalPageType; label: string; path: string }[] = [
  { type: 'privacy', label: 'Privacy Policy', path: '/privacy' },
  { type: 'terms', label: 'Terms & Conditions', path: '/terms' },
  { type: 'refund', label: 'Refund & Cancellation', path: '/refund' },
];

const LegalPage = ({ type }: { type: LegalPageType }) => {
  const page = legalPages[type];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-background/90">
        <div className="container mx-auto flex items-center justify-between px-6 py-4">
          <Link to="/" className="flex items-center gap-3" aria-label="Xpenzy home">
            <FinanceLogo className="h-9 w-9" />
            <span className="text-xl font-bold font-poppins">Xpenzy</span>
          </Link>
          <Button asChild variant="ghost">
            <Link to="/">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to home
            </Link>
          </Button>
        </div>
      </header>

      <main className="container mx-auto max-w-3xl px-6 py-12">
        <p className="text-sm font-medium text-primary">Legal</p>
        <h1 className="mt-2 text-4xl font-bold font-poppins">{page.title}</h1>
        <p className="mt-3 text-sm text-muted-foreground">Last updated: {type === 'privacy' ? PRIVACY_LAST_UPDATED : LEGAL_LAST_UPDATED}</p>
        <p className="mt-6 leading-relaxed text-muted-foreground">{page.intro}</p>

        <nav aria-label="Legal pages" className="mt-8 flex flex-wrap gap-2">
          {legalLinks.map((link) => (
            <Button
              key={link.type}
              asChild
              variant={link.type === type ? 'default' : 'outline'}
              size="sm"
            >
              <Link to={link.path}>{link.label}</Link>
            </Button>
          ))}
        </nav>

        <div className="mt-10 space-y-10">
          {page.sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-xl font-semibold">{section.title}</h2>
              {section.paragraphs?.map((paragraph) => (
                <p key={paragraph} className="mt-3 leading-relaxed text-muted-foreground">
                  {paragraph}
                </p>
              ))}
              {section.bullets && (
                <ul className="mt-3 list-disc space-y-2 pl-6 leading-relaxed text-muted-foreground">
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <div className="mt-12 rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
          Questions? Contact Xpenzy at{' '}
          <a className="font-medium text-primary hover:underline" href={`mailto:${LEGAL_CONTACT_EMAIL}`}>
            {LEGAL_CONTACT_EMAIL}
          </a>
          .
        </div>
      </main>
    </div>
  );
};

export const PrivacyPolicy = () => <LegalPage type="privacy" />;
export const TermsAndConditions = () => <LegalPage type="terms" />;
export const RefundPolicy = () => <LegalPage type="refund" />;
