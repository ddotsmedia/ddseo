import { seo } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { PageTitle } from "@/components/site-ui";
import { ContactForm, NewsletterForm } from "@/components/site-forms";
import { WhatsappButton } from "@/components/whatsapp-button";

const T = { en: "Contact us", ar: "تواصل معنا" }, D = { en: "Ask a question or tell us what you need. We reply by email.", ar: "اطرح سؤالًا أو أخبرنا بما تحتاج. نرد بالبريد الإلكتروني." };
export const generateMetadata = seo("/contact", T, D);

export default async function Contact({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div>
      <PageTitle locale={locale} h={t2(T, locale)} sub={t2(D, locale)} />
      <ContactForm />
      <div className="mt-6"><WhatsappButton locale={locale} /></div>
      <div className="card mt-8 max-w-xl p-4"><NewsletterForm /></div>
    </div>
  );
}
