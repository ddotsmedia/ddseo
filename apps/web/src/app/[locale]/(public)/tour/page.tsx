import { seo } from "@/lib/seo";
import { TourSteps } from "./tour-steps";
import { t2 } from "@/lib/public-content";

export const generateMetadata = seo("/tour", { en: "60-second tour", ar: "جولة في 60 ثانية" }, { en: "See what DDSEO does in a minute.", ar: "شاهد ما يفعله DDSEO في دقيقة." });

export default async function Tour({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4">
      <h1 className="text-3xl font-semibold">{t2({ en: "The 60-second tour", ar: "جولة في 60 ثانية" }, locale)}</h1>
      <p className="text-[var(--muted)]">{t2({ en: "Five screens from a sample workspace. Click Next to see how DDSEO works. All numbers on these screens are sample data.", ar: "خمس شاشات من مساحة عمل تجريبية. اضغط التالي لترى كيف يعمل DDSEO. كل الأرقام في هذه الشاشات بيانات تجريبية." }, locale)}</p>
      <TourSteps locale={locale} />
    </div>
  );
}
