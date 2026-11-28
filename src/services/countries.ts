// src/data/countries.ts
// ═══════════════════════════════════════════════════════════════════════════
// COUNTRIES DATA — Complete 12-Country Dataset
// ═══════════════════════════════════════════════════════════════════════════
// Har country ke liye: publishers, competitors, regulations, calendar,
// payment methods, search behavior, industry benchmarks
// ═══════════════════════════════════════════════════════════════════════════

// ────────────────────────────────────────────────────────────────
// TYPE DEFINITIONS
// ────────────────────────────────────────────────────────────────

export interface Publisher {
  name: string;
  domain: string;
  da: number;
  language: 'en' | 'local';
  sector: 'tech' | 'business' | 'general' | 'finance';
  whatWorks: string;
}

export interface BacklinkSource {
  domain: string;
  da: number;
  type: 'news' | 'blog' | 'directory' | 'forum' | 'gov';
  difficulty: 'easy' | 'medium' | 'hard';
}

export interface Competitor {
  name: string;
  domain: string;
  da: number;
  strength: string;
  weakness: string;
}

export interface CalendarEvent {
  period: string;
  event: string;
  behavior: string;
  contentPriority: 'MAXIMUM' | 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface IndustryBenchmark {
  aovUSD: number;
  cvr: number;
  cacUSD: number;
  primaryKPIs: string[];
  monetization: string[];
}

export interface CountryData {
  code: string;
  name: string;
  nameLocal: string;
  region: 'asia' | 'europe' | 'americas' | 'mena' | 'apac';
  currency: { code: string; symbol: string; rateToUSD: number; locale: string };
  languages: { primary: string; secondary?: string[]; localSearchPercent: number };
  publishers: Publisher[];
  backlinkSources: { niche: string; domains: BacklinkSource[] }[];
  competitors: { niche: string; brands: Competitor[] }[];
  regulations: {
    dataPrivacy: { law: string; authority: string; requirements: string[] };
    tax: { framework: string; vat: number; eInvoicing: string };
    businessRegistration: { freeZones?: string[]; authority: string };
    compliance: string[];
  };
  calendar: CalendarEvent[];
  payments: { cards: string[]; wallets: string[]; bnpl: string[]; bank: string[] };
  searchBehavior: {
    mobilePercent: number;
    buyingDays: number;
    languageMix: { en: number; local: number };
    internetPenetration: number;
    ecommercePenetration: number;
  };
  industries: {
    saas: IndustryBenchmark;
    blog: IndustryBenchmark;
    ecommerce: IndustryBenchmark;
  };
}

// ────────────────────────────────────────────────────────────────
// SERPAPI & TRENDS MAPPINGS
// ────────────────────────────────────────────────────────────────

export const countryToGL: Record<string, string> = {
  us: 'us', gb: 'gb', ca: 'ca', au: 'au', de: 'de', sg: 'sg',
  sa: 'sa', ae: 'ae', pk: 'pk', in: 'in', tr: 'tr', my: 'my',
};

export const countryToGeo: Record<string, string> = {
  us: 'US', gb: 'GB', ca: 'CA', au: 'AU', de: 'DE', sg: 'SG',
  sa: 'SA', ae: 'AE', pk: 'PK', in: 'IN', tr: 'TR', my: 'MY',
};

export const countryToCurrency: Record<string, string> = {
  us: 'USD', gb: 'GBP', ca: 'CAD', au: 'AUD', de: 'EUR', sg: 'SGD',
  sa: 'SAR', ae: 'AED', pk: 'PKR', in: 'INR', tr: 'TRY', my: 'MYR',
};

// ────────────────────────────────────────────────────────────────
// 12 COUNTRIES DATA
// ────────────────────────────────────────────────────────────────

export const countriesData: Record<string, CountryData> = {
  // ══════════════════════════════════════════════════════════════
  // UNITED STATES
  // ══════════════════════════════════════════════════════════════
  us: {
    code: 'us',
    name: 'United States',
    nameLocal: 'United States',
    region: 'americas',
    currency: { code: 'USD', symbol: '$', rateToUSD: 1, locale: 'en-US' },
    languages: { primary: 'en', localSearchPercent: 0 },
    publishers: [
      { name: 'Search Engine Journal', domain: 'searchenginejournal.com', da: 85, language: 'en', sector: 'tech', whatWorks: 'Data-driven SEO analysis' },
      { name: 'Moz Blog', domain: 'moz.com', da: 89, language: 'en', sector: 'tech', whatWorks: 'In-depth SEO guides' },
      { name: 'TechCrunch', domain: 'techcrunch.com', da: 93, language: 'en', sector: 'tech', whatWorks: 'Startup and tech news' },
      { name: 'The Verge', domain: 'theverge.com', da: 91, language: 'en', sector: 'tech', whatWorks: 'Consumer tech reviews' },
      { name: 'Wired', domain: 'wired.com', da: 92, language: 'en', sector: 'tech', whatWorks: 'Deep tech journalism' },
      { name: 'Ars Technica', domain: 'arstechnica.com', da: 89, language: 'en', sector: 'tech', whatWorks: 'Technical deep dives' },
      { name: 'PCMag', domain: 'pcmag.com', da: 86, language: 'en', sector: 'tech', whatWorks: 'Product reviews' },
      { name: 'CNET', domain: 'cnet.com', da: 90, language: 'en', sector: 'tech', whatWorks: 'Consumer tech news' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 'techcrunch.com', da: 93, type: 'news', difficulty: 'hard' },
          { domain: 'producthunt.com', da: 85, type: 'directory', difficulty: 'easy' },
          { domain: 'news.ycombinator.com', da: 89, type: 'forum', difficulty: 'hard' },
          { domain: 'indiehackers.com', da: 75, type: 'forum', difficulty: 'medium' },
          { domain: 'g2.com', da: 82, type: 'directory', difficulty: 'medium' },
          { domain: 'capterra.com', da: 84, type: 'directory', difficulty: 'medium' },
          { domain: 'saasworthy.com', da: 65, type: 'directory', difficulty: 'easy' },
          { domain: 'reddit.com/r/saas', da: 91, type: 'forum', difficulty: 'medium' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'problogger.com', da: 78, type: 'blog', difficulty: 'medium' },
          { domain: 'copyblogger.com', da: 82, type: 'blog', difficulty: 'medium' },
          { domain: 'smartblogger.com', da: 76, type: 'blog', difficulty: 'easy' },
          { domain: 'incomeDiary.com', da: 65, type: 'blog', difficulty: 'easy' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'shopify.com/blog', da: 92, type: 'blog', difficulty: 'hard' },
          { domain: 'bigcommerce.com', da: 82, type: 'blog', difficulty: 'medium' },
          { domain: 'ecommercefuel.com', da: 68, type: 'blog', difficulty: 'easy' },
          { domain: 'practicalecommerce.com', da: 72, type: 'blog', difficulty: 'medium' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'G2', domain: 'g2.com', da: 82, strength: 'Huge review database', weakness: 'No pricing transparency' },
          { name: 'Capterra', domain: 'capterra.com', da: 84, strength: 'Gartner backing', weakness: 'Outdated reviews' },
          { name: 'TrustRadius', domain: 'trustradius.com', da: 78, strength: 'Verified reviews', weakness: 'Smaller database' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 'TechCrunch', domain: 'techcrunch.com', da: 93, strength: 'Brand authority', weakness: 'No SEO tutorials' },
          { name: 'The Verge', domain: 'theverge.com', da: 91, strength: 'Large audience', weakness: 'Not monetization-focused' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'Shopify Blog', domain: 'shopify.com', da: 92, strength: 'Platform authority', weakness: 'Biased toward Shopify' },
          { name: 'BigCommerce', domain: 'bigcommerce.com', da: 82, strength: 'Enterprise focus', weakness: 'Limited SMB content' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'CCPA (California), HIPAA (health), state-wise privacy laws',
        authority: 'Federal Trade Commission (FTC) / State AGs',
        requirements: ['Consumer data rights', 'Privacy policy required', 'Cookie consent (varies by state)'],
      },
      tax: {
        framework: 'Sales tax varies by state (0-10.25%)',
        vat: 0,
        eInvoicing: 'Not mandated federally',
      },
      businessRegistration: {
        authority: 'State Secretary of State (Delaware, Wyoming, etc.)',
      },
      compliance: ['ADA accessibility', 'FTC advertising rules', 'CAN-SPAM Act'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'New Year, Q1 budgets', behavior: 'Peak B2B planning and purchasing', contentPriority: 'HIGH' },
      { period: 'Mar – Apr', event: 'Tax season', behavior: 'High financial product search', contentPriority: 'HIGH' },
      { period: 'May – Jun', event: 'Q2 close, graduation', behavior: 'B2B deals close, hiring picks up', contentPriority: 'MEDIUM' },
      { period: 'Jul – Aug', event: 'Summer, back-to-school', behavior: 'Low B2B activity, consumer spending', contentPriority: 'LOW' },
      { period: 'Sep – Oct', event: 'Q4 planning, fall conferences', behavior: 'B2B planning for Q4 and next year', contentPriority: 'HIGH' },
      { period: 'Nov – Dec', event: 'Black Friday, Christmas, holidays', behavior: 'Peak consumer spending', contentPriority: 'MAXIMUM' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard', 'Amex', 'Discover'],
      wallets: ['Apple Pay', 'Google Pay', 'PayPal'],
      bnpl: ['Afterpay', 'Klarna', 'Affirm'],
      bank: ['ACH', 'Wire transfer', 'Plaid'],
    },
    searchBehavior: {
      mobilePercent: 60,
      buyingDays: 30,
      languageMix: { en: 95, local: 5 },
      internetPenetration: 92,
      ecommercePenetration: 78,
    },
    industries: {
      saas: { aovUSD: 500, cvr: 0.032, cacUSD: 250, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based', 'enterprise'] },
      blog: { aovUSD: 15, cvr: 0.014, cacUSD: 8, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 85, cvr: 0.025, cacUSD: 25, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // UNITED KINGDOM
  // ══════════════════════════════════════════════════════════════
  gb: {
    code: 'gb',
    name: 'United Kingdom',
    nameLocal: 'United Kingdom',
    region: 'europe',
    currency: { code: 'GBP', symbol: '£', rateToUSD: 0.79, locale: 'en-GB' },
    languages: { primary: 'en', localSearchPercent: 0 },
    publishers: [
      { name: 'The Drum', domain: 'thedrum.com', da: 75, language: 'en', sector: 'business', whatWorks: 'Marketing case studies' },
      { name: 'Econsultancy', domain: 'econsultancy.com', da: 78, language: 'en', sector: 'business', whatWorks: 'Digital marketing guides' },
      { name: 'TechRadar', domain: 'techradar.com', da: 90, language: 'en', sector: 'tech', whatWorks: 'Product reviews' },
      { name: 'The Register', domain: 'theregister.com', da: 88, language: 'en', sector: 'tech', whatWorks: 'Enterprise tech news' },
      { name: 'Wired UK', domain: 'wired.co.uk', da: 85, language: 'en', sector: 'tech', whatWorks: 'Tech journalism' },
      { name: 'Computer Weekly', domain: 'computerweekly.com', da: 82, language: 'en', sector: 'tech', whatWorks: 'IT industry news' },
      { name: 'BBC Technology', domain: 'bbc.com/news/technology', da: 95, language: 'en', sector: 'general', whatWorks: 'Mainstream tech news' },
      { name: 'The Guardian Tech', domain: 'theguardian.com/uk/technology', da: 94, language: 'en', sector: 'general', whatWorks: 'Tech analysis' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 'techcrunch.com', da: 93, type: 'news', difficulty: 'hard' },
          { domain: 'sifted.eu', da: 68, type: 'news', difficulty: 'medium' },
          { domain: 'uktech.news', da: 62, type: 'news', difficulty: 'easy' },
          { domain: 'producthunt.com', da: 85, type: 'directory', difficulty: 'easy' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'problogger.com', da: 78, type: 'blog', difficulty: 'medium' },
          { domain: 'copyblogger.com', da: 82, type: 'blog', difficulty: 'medium' },
          { domain: 'bloggingwizard.com', da: 65, type: 'blog', difficulty: 'easy' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'econsultancy.com', da: 78, type: 'blog', difficulty: 'medium' },
          { domain: 'internetretailing.net', da: 68, type: 'news', difficulty: 'easy' },
          { domain: 'channelx.world', da: 55, type: 'blog', difficulty: 'easy' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'Capterra UK', domain: 'capterra.co.uk', da: 82, strength: 'Gartner brand', weakness: 'Same global reviews' },
          { name: 'SaaSworthy UK', domain: 'saasworthy.com/uk', da: 65, strength: 'Local listings', weakness: 'Limited depth' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 'TechRadar', domain: 'techradar.com', da: 90, strength: 'Massive audience', weakness: 'Not monetization-focused' },
          { name: 'The Register', domain: 'theregister.com', da: 88, strength: 'B2B authority', weakness: 'No beginner guides' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'Econsultancy', domain: 'econsultancy.com', da: 78, strength: 'Industry reports', weakness: 'Paywalled' },
          { name: 'Internet Retailing', domain: 'internetretailing.net', da: 68, strength: 'UK retail focus', weakness: 'Smaller traffic' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'UK GDPR + Data Protection Act 2018',
        authority: 'Information Commissioner\'s Office (ICO)',
        requirements: ['Consent for data collection', 'Right to erasure', 'DPO required for some orgs'],
      },
      tax: {
        framework: 'VAT 20%',
        vat: 20,
        eInvoicing: 'Making Tax Digital (MTD) for VAT',
      },
      businessRegistration: {
        authority: 'Companies House',
      },
      compliance: ['FCA regulations (financial)', 'CMA consumer protection', 'PECR (marketing)'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'New Year, Q1 budgets', behavior: 'B2B planning', contentPriority: 'HIGH' },
      { period: 'Mar – Apr', event: 'End of tax year (April 5)', behavior: 'Financial product searches peak', contentPriority: 'HIGH' },
      { period: 'May – Jun', event: 'Q2 close, spring events', behavior: 'B2B deal closing', contentPriority: 'MEDIUM' },
      { period: 'Jul – Aug', event: 'Summer holidays', behavior: 'Low B2B activity', contentPriority: 'LOW' },
      { period: 'Sep – Oct', event: 'Q4 planning, autumn conferences', behavior: 'B2B planning', contentPriority: 'HIGH' },
      { period: 'Nov – Dec', event: 'Black Friday, Christmas', behavior: 'Peak consumer spending', contentPriority: 'MAXIMUM' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard', 'Amex'],
      wallets: ['Apple Pay', 'Google Pay', 'PayPal'],
      bnpl: ['Klarna', 'Clearpay', 'Laybuy'],
      bank: ['Faster Payments', 'BACS', 'Open Banking'],
    },
    searchBehavior: {
      mobilePercent: 62,
      buyingDays: 35,
      languageMix: { en: 100, local: 0 },
      internetPenetration: 95,
      ecommercePenetration: 82,
    },
    industries: {
      saas: { aovUSD: 450, cvr: 0.030, cacUSD: 220, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based', 'enterprise'] },
      blog: { aovUSD: 12, cvr: 0.013, cacUSD: 7, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 75, cvr: 0.024, cacUSD: 22, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // UNITED ARAB EMIRATES
  // ══════════════════════════════════════════════════════════════
  ae: {
    code: 'ae',
    name: 'United Arab Emirates',
    nameLocal: 'الإمارات العربية المتحدة',
    region: 'mena',
    currency: { code: 'AED', symbol: 'AED ', rateToUSD: 3.67, locale: 'en-AE' },
    languages: { primary: 'en', secondary: ['ar'], localSearchPercent: 35 },
    publishers: [
      { name: 'Gulf News', domain: 'gulfnews.com', da: 88, language: 'en', sector: 'general', whatWorks: 'Data-driven insights' },
      { name: 'Khaleej Times', domain: 'khaleejtimes.com', da: 87, language: 'en', sector: 'general', whatWorks: 'Human stories + practical advice' },
      { name: 'Zawya', domain: 'zawya.com', da: 82, language: 'en', sector: 'business', whatWorks: 'Financial and B2B analysis' },
      { name: 'Arabian Business', domain: 'arabianbusiness.com', da: 81, language: 'en', sector: 'business', whatWorks: 'Executive insights' },
      { name: 'The National', domain: 'thenationalnews.com', da: 84, language: 'en', sector: 'general', whatWorks: 'In-depth news' },
      { name: 'Wired Middle East', domain: 'wired.me', da: 82, language: 'en', sector: 'tech', whatWorks: 'Deep tech + future-focused' },
      { name: 'Al Bayan', domain: 'albayan.ae', da: 78, language: 'local', sector: 'general', whatWorks: 'Arabic-first government news' },
      { name: 'Al Khaleej', domain: 'alkhaleej.ae', da: 76, language: 'local', sector: 'general', whatWorks: 'Arabic business news' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 'zawya.com', da: 82, type: 'news', difficulty: 'hard' },
          { domain: 'arabianbusiness.com', da: 81, type: 'news', difficulty: 'hard' },
          { domain: 'gulfbusiness.com', da: 74, type: 'news', difficulty: 'medium' },
          { domain: 'wamda.com', da: 68, type: 'news', difficulty: 'medium' },
          { domain: 'magnitt.com', da: 72, type: 'directory', difficulty: 'easy' },
          { domain: 'dubaichamber.com', da: 78, type: 'gov', difficulty: 'hard' },
          { domain: 'difc.ae', da: 85, type: 'gov', difficulty: 'hard' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'gulfnews.com', da: 88, type: 'news', difficulty: 'hard' },
          { domain: 'khaleejtimes.com', da: 87, type: 'news', difficulty: 'hard' },
          { domain: 'wamda.com', da: 68, type: 'news', difficulty: 'medium' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'zawya.com', da: 82, type: 'news', difficulty: 'hard' },
          { domain: 'magnitt.com', da: 72, type: 'directory', difficulty: 'easy' },
          { domain: 'wamda.com', da: 68, type: 'news', difficulty: 'medium' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'LeadWave', domain: 'getleadwave.io', da: 52, strength: 'Aggregator traffic', weakness: 'No AED pricing' },
          { name: 'Seedtable', domain: 'seedtable.com', da: 41, strength: 'Annual roundups', weakness: 'No Arabic, outdated content' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 'Zawya', domain: 'zawya.com', da: 82, strength: 'B2B authority', weakness: 'No tutorials' },
          { name: 'Arabian Business', domain: 'arabianbusiness.com', da: 81, strength: 'Executive audience', weakness: 'No beginner guides' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'Noon', domain: 'noon.com', da: 78, strength: 'Local marketplace', weakness: 'No seller insights' },
          { name: 'Amazon.ae', domain: 'amazon.ae', da: 85, strength: 'Global trust', weakness: 'No local seller data' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'UAE PDPL (Federal Decree-Law No. 45 of 2021)',
        authority: 'UAE Data Office',
        requirements: ['Consent for data collection', 'Data residency options', 'Breach notification within 72 hours'],
      },
      tax: {
        framework: 'VAT 5% + Corporate Tax 9% (2023+)',
        vat: 5,
        eInvoicing: 'FTA e-invoicing mandatory by July 2026',
      },
      businessRegistration: {
        freeZones: ['DIFC', 'ADGM', 'Dubai Internet City', 'Dubai Silicon Oasis', 'DMCC'],
        authority: 'DED (Department of Economic Development)',
      },
      compliance: ['Emiratisation quotas', 'AML/CFT regulations', 'Economic Substance Regulations'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'New Year, Dubai Shopping Festival', behavior: 'Retail peak, hiring season', contentPriority: 'HIGH' },
      { period: 'Mar – Apr', event: 'Ramadan + Eid al-Fitr', behavior: 'Reduced corporate activity during Ramadan; spike post-Eid', contentPriority: 'MEDIUM' },
      { period: 'May – Jun', event: 'Pre-summer hiring, Q2 close', behavior: 'B2B sales cycles peak before summer', contentPriority: 'MAXIMUM' },
      { period: 'Jul – Aug', event: 'Summer exodus', behavior: 'Expats on holiday, low activity', contentPriority: 'LOW' },
      { period: 'Sep – Oct', event: 'Autumn return, GITEX', behavior: 'Re-engagement, GITEX (Oct) tech event', contentPriority: 'HIGH' },
      { period: 'Nov – Dec', event: 'National Day (Dec 2), year-end', behavior: 'Year-end procurement, celebrations', contentPriority: 'HIGH' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard', 'Amex'],
      wallets: ['Careem Pay', 'e& money', 'Apple Pay'],
      bnpl: ['Tabby', 'Tamara'],
      bank: ['SWIFT', 'Local IBAN'],
    },
    searchBehavior: {
      mobilePercent: 68,
      buyingDays: 45,
      languageMix: { en: 65, local: 35 },
      internetPenetration: 98,
      ecommercePenetration: 72,
    },
    industries: {
      saas: { aovUSD: 298, cvr: 0.032, cacUSD: 107, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based', 'enterprise'] },
      blog: { aovUSD: 15, cvr: 0.014, cacUSD: 8, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 85, cvr: 0.025, cacUSD: 25, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // MALAYSIA
  // ══════════════════════════════════════════════════════════════
  my: {
    code: 'my',
    name: 'Malaysia',
    nameLocal: 'Malaysia',
    region: 'apac',
    currency: { code: 'MYR', symbol: 'RM ', rateToUSD: 4.7, locale: 'en-MY' },
    languages: { primary: 'en', secondary: ['ms'], localSearchPercent: 35 },
    publishers: [
      { name: 'Lowyat.NET', domain: 'lowyat.net', da: 76, language: 'en', sector: 'tech', whatWorks: 'Technology portal & forum' },
      { name: 'SoyaCincau', domain: 'soyacincau.com', da: 74, language: 'en', sector: 'tech', whatWorks: 'Tech & lifestyle portal' },
      { name: 'TechNave', domain: 'technave.com', da: 66, language: 'en', sector: 'tech', whatWorks: 'Mobile & hardware reviews' },
      { name: 'Vulcan Post Malaysia', domain: 'vulcanpost.com', da: 68, language: 'en', sector: 'business', whatWorks: 'Business & startup media' },
      { name: 'Digital News Asia', domain: 'digitalnewsasia.com', da: 74, language: 'en', sector: 'tech', whatWorks: 'Tech news & business' },
      { name: 'Amanz.my', domain: 'amanz.my', da: 68, language: 'en', sector: 'tech', whatWorks: 'Tech news & reviews' },
      { name: 'The Star Tech', domain: 'thestar.com.my/tech', da: 82, language: 'en', sector: 'general', whatWorks: 'Mainstream tech news' },
    ],
    backlinkSources: [
      {
        niche: 'blog',
        domains: [
          { domain: 'lowyat.net', da: 76, type: 'forum', difficulty: 'medium' },
          { domain: 'soyacincau.com', da: 74, type: 'news', difficulty: 'hard' },
          { domain: 'vulcanpost.com', da: 68, type: 'news', difficulty: 'medium' },
          { domain: 'amanz.my', da: 68, type: 'news', difficulty: 'medium' },
          { domain: 'technave.com', da: 66, type: 'news', difficulty: 'medium' },
        ],
      },
      {
        niche: 'saas',
        domains: [
          { domain: 'lowyat.net', da: 76, type: 'forum', difficulty: 'medium' },
          { domain: 'vulcanpost.com', da: 68, type: 'news', difficulty: 'medium' },
          { domain: 'developer.kaki', da: 55, type: 'forum', difficulty: 'easy' },
          { domain: 'cari.com.my', da: 62, type: 'forum', difficulty: 'easy' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'lowyat.net', da: 76, type: 'forum', difficulty: 'medium' },
          { domain: 'soyacincau.com', da: 74, type: 'news', difficulty: 'hard' },
          { domain: 'vulcanpost.com', da: 68, type: 'news', difficulty: 'medium' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'blog',
        brands: [
          { name: 'Amanz.my', domain: 'amanz.my', da: 68, strength: 'Consumer tech reviews', weakness: 'No monetization guides' },
          { name: 'SoyaCincau', domain: 'soyacincau.com', da: 74, strength: 'Tech lifestyle', weakness: 'No SEO tutorials' },
          { name: 'Lowyat.NET', domain: 'lowyat.net', da: 76, strength: 'Community forum', weakness: 'No structured content' },
        ],
      },
      {
        niche: 'saas',
        brands: [
          { name: 'Developer Kaki', domain: 'developer.kaki', da: 55, strength: 'Developer community', weakness: 'Small audience' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'Shopee MY', domain: 'shopee.com.my', da: 82, strength: 'Marketplace', weakness: 'No seller SEO insights' },
          { name: 'Lazada MY', domain: 'lazada.com.my', da: 78, strength: 'Ecommerce platform', weakness: 'No monetization guides' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'PDPA 2010 (Personal Data Protection Act)',
        authority: 'Personal Data Protection Department (JPDP)',
        requirements: ['Consent for data collection', 'Privacy notice', 'Data breach notification'],
      },
      tax: {
        framework: 'SST (Sales and Service Tax) 8%',
        vat: 8,
        eInvoicing: 'MyInvois (LHDN) mandatory phased rollout 2024-2025',
      },
      businessRegistration: {
        authority: 'SSM (Companies Commission of Malaysia)',
      },
      compliance: ['MCMC content guidelines', 'Consumer Protection Act 1999'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'Chinese New Year', behavior: 'Peak retail, family spending', contentPriority: 'MAXIMUM' },
      { period: 'Mar – Apr', event: 'Ramadan + Hari Raya Puasa', behavior: 'Peak retail during Ramadan, post-Raya B2B', contentPriority: 'HIGH' },
      { period: 'May – Jun', event: 'Wesak Day, Gawai Dayak', behavior: 'Q2 close, mid-year planning', contentPriority: 'HIGH' },
      { period: 'Jul – Aug', event: 'Merdeka (Aug 31), National Day', behavior: 'Q3 activities, patriotic campaigns', contentPriority: 'HIGH' },
      { period: 'Sep – Oct', event: 'Malaysia Day (Sep 16), Deepavali', behavior: 'Q3/Q4 transition, festive spending', contentPriority: 'MEDIUM' },
      { period: 'Nov – Dec', event: 'Year-end sales, Christmas', behavior: 'Peak consumer spending, school holidays', contentPriority: 'MAXIMUM' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard', 'Amex'],
      wallets: ['Touch \'n Go', 'GrabPay', 'Boost'],
      bnpl: ['Atome', 'SPayLater'],
      bank: ['FPX', 'DuitNow', 'Maybank2u'],
    },
    searchBehavior: {
      mobilePercent: 70,
      buyingDays: 45,
      languageMix: { en: 65, local: 35 },
      internetPenetration: 97,
      ecommercePenetration: 62,
    },
    industries: {
      saas: { aovUSD: 100, cvr: 0.032, cacUSD: 50, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based', 'enterprise'] },
      blog: { aovUSD: 5, cvr: 0.012, cacUSD: 3, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 35, cvr: 0.022, cacUSD: 10, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // CANADA
  // ══════════════════════════════════════════════════════════════
  ca: {
    code: 'ca',
    name: 'Canada',
    nameLocal: 'Canada',
    region: 'americas',
    currency: { code: 'CAD', symbol: 'C$', rateToUSD: 1.36, locale: 'en-CA' },
    languages: { primary: 'en', secondary: ['fr'], localSearchPercent: 25 },
    publishers: [
      { name: 'BetaKit', domain: 'betakit.com', da: 65, language: 'en', sector: 'tech', whatWorks: 'Canadian tech news' },
      { name: 'The Globe and Mail', domain: 'theglobeandmail.com', da: 91, language: 'en', sector: 'business', whatWorks: 'Business news' },
      { name: 'IT World Canada', domain: 'itworldcanada.com', da: 62, language: 'en', sector: 'tech', whatWorks: 'Enterprise tech' },
      { name: 'TechVibes', domain: 'techvibes.com', da: 58, language: 'en', sector: 'tech', whatWorks: 'Startup news' },
      { name: 'Les Affaires', domain: 'lesaffaires.com', da: 72, language: 'local', sector: 'business', whatWorks: 'French business news' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 'betakit.com', da: 65, type: 'news', difficulty: 'easy' },
          { domain: 'itworldcanada.com', da: 62, type: 'news', difficulty: 'easy' },
          { domain: 'producthunt.com', da: 85, type: 'directory', difficulty: 'easy' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'betakit.com', da: 65, type: 'news', difficulty: 'easy' },
          { domain: 'techvibes.com', da: 58, type: 'news', difficulty: 'easy' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'itworldcanada.com', da: 62, type: 'news', difficulty: 'easy' },
          { domain: 'canadiansme.ca', da: 58, type: 'blog', difficulty: 'easy' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'BetaKit', domain: 'betakit.com', da: 65, strength: 'Canadian tech focus', weakness: 'No SaaS comparisons' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 'TechVibes', domain: 'techvibes.com', da: 58, strength: 'Startup coverage', weakness: 'Limited SEO content' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'Shopify CA', domain: 'shopify.com/ca', da: 92, strength: 'Canadian success story', weakness: 'Platform-biased' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'PIPEDA (federal) + Quebec Law 25 (provincial)',
        authority: 'Privacy Commissioner of Canada',
        requirements: ['Consent for data collection', 'Privacy policy', 'Breach reporting'],
      },
      tax: {
        framework: 'GST 5% + PST (varies by province)',
        vat: 5,
        eInvoicing: 'Not mandated federally',
      },
      businessRegistration: {
        authority: 'Corporations Canada',
      },
      compliance: ['CASL (anti-spam)', 'Competition Act', 'Quebec French language law (Bill 96)'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'New Year, Q1 budgets', behavior: 'B2B planning', contentPriority: 'HIGH' },
      { period: 'Mar – Apr', event: 'Tax season (Apr 30)', behavior: 'Financial product searches', contentPriority: 'HIGH' },
      { period: 'May – Jun', event: 'Victoria Day, Q2 close', behavior: 'B2B deals close', contentPriority: 'MEDIUM' },
      { period: 'Jul – Aug', event: 'Summer, Canada Day', behavior: 'Low B2B activity', contentPriority: 'LOW' },
      { period: 'Sep – Oct', event: 'Q4 planning, Thanksgiving (Oct)', behavior: 'B2B planning', contentPriority: 'HIGH' },
      { period: 'Nov – Dec', event: 'Black Friday, Christmas', behavior: 'Peak consumer spending', contentPriority: 'MAXIMUM' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard', 'Amex'],
      wallets: ['Apple Pay', 'Google Pay', 'PayPal'],
      bnpl: ['Afterpay', 'Klarna', 'Sezzle'],
      bank: ['Interac e-Transfer', 'EFT', 'PAD'],
    },
    searchBehavior: {
      mobilePercent: 60,
      buyingDays: 32,
      languageMix: { en: 75, local: 25 },
      internetPenetration: 94,
      ecommercePenetration: 76,
    },
    industries: {
      saas: { aovUSD: 400, cvr: 0.030, cacUSD: 200, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based', 'enterprise'] },
      blog: { aovUSD: 12, cvr: 0.013, cacUSD: 6, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 70, cvr: 0.024, cacUSD: 20, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // AUSTRALIA
  // ══════════════════════════════════════════════════════════════
  au: {
    code: 'au',
    name: 'Australia',
    nameLocal: 'Australia',
    region: 'apac',
    currency: { code: 'AUD', symbol: 'A$', rateToUSD: 1.52, locale: 'en-AU' },
    languages: { primary: 'en', localSearchPercent: 0 },
    publishers: [
      { name: 'Startup Daily', domain: 'startupdaily.net', da: 58, language: 'en', sector: 'tech', whatWorks: 'Australian startup news' },
      { name: 'SmartCompany', domain: 'smartcompany.com.au', da: 65, language: 'en', sector: 'business', whatWorks: 'SME business news' },
      { name: 'ITNews', domain: 'itnews.com.au', da: 74, language: 'en', sector: 'tech', whatWorks: 'Enterprise tech news' },
      { name: 'Finder', domain: 'finder.com.au', da: 72, language: 'en', sector: 'finance', whatWorks: 'Financial product comparisons' },
      { name: 'The Australian', domain: 'theaustralian.com.au', da: 86, language: 'en', sector: 'general', whatWorks: 'Mainstream news' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 'startupdaily.net', da: 58, type: 'news', difficulty: 'easy' },
          { domain: 'itnews.com.au', da: 74, type: 'news', difficulty: 'medium' },
          { domain: 'producthunt.com', da: 85, type: 'directory', difficulty: 'easy' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'smartcompany.com.au', da: 65, type: 'news', difficulty: 'easy' },
          { domain: 'startupdaily.net', da: 58, type: 'news', difficulty: 'easy' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'smartcompany.com.au', da: 65, type: 'news', difficulty: 'easy' },
          { domain: 'itnews.com.au', da: 74, type: 'news', difficulty: 'medium' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'Finder', domain: 'finder.com.au', da: 72, strength: 'Financial comparisons', weakness: 'No SaaS reviews' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 'Startup Daily', domain: 'startupdaily.net', da: 58, strength: 'Startup coverage', weakness: 'No SEO tutorials' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'SmartCompany', domain: 'smartcompany.com.au', da: 65, strength: 'SME focus', weakness: 'No ecommerce guides' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'Privacy Act 1988 (Cth)',
        authority: 'Office of the Australian Information Commissioner (OAIC)',
        requirements: ['Consent for data collection', 'Privacy policy', 'Breach notification'],
      },
      tax: {
        framework: 'GST 10%',
        vat: 10,
        eInvoicing: 'Not mandated federally',
      },
      businessRegistration: {
        authority: 'ASIC (Australian Securities & Investments Commission)',
      },
      compliance: ['Spam Act 2003', 'Competition and Consumer Act'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'New Year, Q1 budgets', behavior: 'B2B planning', contentPriority: 'HIGH' },
      { period: 'Mar – Apr', event: 'End of Q1, Easter', behavior: 'Q1 close, holiday', contentPriority: 'MEDIUM' },
      { period: 'May – Jun', event: 'End of financial year (June 30)', behavior: 'Financial product searches peak', contentPriority: 'MAXIMUM' },
      { period: 'Jul – Aug', event: 'New financial year, winter', behavior: 'Q3 planning', contentPriority: 'MEDIUM' },
      { period: 'Sep – Oct', event: 'Q3 close, spring', behavior: 'B2B deals close', contentPriority: 'HIGH' },
      { period: 'Nov – Dec', event: 'Black Friday, Christmas, summer', behavior: 'Peak consumer spending', contentPriority: 'MAXIMUM' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard', 'Amex'],
      wallets: ['Apple Pay', 'Google Pay', 'PayPal'],
      bnpl: ['Afterpay', 'Zip', 'Humm'],
      bank: ['BPAY', 'PayTo', 'Osko'],
    },
    searchBehavior: {
      mobilePercent: 62,
      buyingDays: 33,
      languageMix: { en: 100, local: 0 },
      internetPenetration: 93,
      ecommercePenetration: 74,
    },
    industries: {
      saas: { aovUSD: 380, cvr: 0.030, cacUSD: 190, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based', 'enterprise'] },
      blog: { aovUSD: 12, cvr: 0.013, cacUSD: 6, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 70, cvr: 0.024, cacUSD: 20, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // GERMANY
  // ══════════════════════════════════════════════════════════════
  de: {
    code: 'de',
    name: 'Germany',
    nameLocal: 'Deutschland',
    region: 'europe',
    currency: { code: 'EUR', symbol: '€', rateToUSD: 0.92, locale: 'de-DE' },
    languages: { primary: 'de', secondary: ['en'], localSearchPercent: 90 },
    publishers: [
      { name: 't3n', domain: 't3n.de', da: 82, language: 'local', sector: 'tech', whatWorks: 'Tech and digital news' },
      { name: 'OnlineMarketing.de', domain: 'onlinemarketing.de', da: 62, language: 'local', sector: 'business', whatWorks: 'Marketing insights' },
      { name: 'Heise Online', domain: 'heise.de', da: 88, language: 'local', sector: 'tech', whatWorks: 'Technical deep dives' },
      { name: 'Golem', domain: 'golem.de', da: 82, language: 'local', sector: 'tech', whatWorks: 'Tech news' },
      { name: 'Handelsblatt', domain: 'handelsblatt.com', da: 90, language: 'local', sector: 'business', whatWorks: 'Business news' },
      { name: 'Wired Germany', domain: 'wired.de', da: 78, language: 'local', sector: 'tech', whatWorks: 'Tech journalism' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 't3n.de', da: 82, type: 'news', difficulty: 'medium' },
          { domain: 'heise.de', da: 88, type: 'news', difficulty: 'hard' },
          { domain: 'gruenderszene.de', da: 68, type: 'news', difficulty: 'easy' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'onlinemarketing.de', da: 62, type: 'blog', difficulty: 'easy' },
          { domain: 't3n.de', da: 82, type: 'news', difficulty: 'medium' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'onlinemarketing.de', da: 62, type: 'blog', difficulty: 'easy' },
          { domain: 'heise.de', da: 88, type: 'news', difficulty: 'hard' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'OMR Reviews', domain: 'omr.com/reviews', da: 72, strength: 'German SaaS reviews', weakness: 'Limited to OMR audience' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 't3n', domain: 't3n.de', da: 82, strength: 'Tech authority', weakness: 'No monetization guides' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'OnlineMarketing.de', domain: 'onlinemarketing.de', da: 62, strength: 'Marketing focus', weakness: 'No ecommerce tutorials' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'GDPR + Bundesdatenschutzgesetz (BDSG)',
        authority: 'Bundesbeauftragter für den Datenschutz (BfDI)',
        requirements: ['Consent for data collection', 'Right to erasure', 'DPO required for some orgs'],
      },
      tax: {
        framework: 'VAT 19%',
        vat: 19,
        eInvoicing: 'E-invoicing mandatory for B2B (2025+)',
      },
      businessRegistration: {
        authority: 'Handelsregister (Commercial Register)',
      },
      compliance: ['TMG (Telemediengesetz)', 'UWG (competition law)', 'Impressum requirement'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'New Year, Q1 budgets', behavior: 'B2B planning', contentPriority: 'HIGH' },
      { period: 'Mar – Apr', event: 'Easter, Q1 close', behavior: 'Holiday + Q1 close', contentPriority: 'MEDIUM' },
      { period: 'May – Jun', event: 'Q2 close, summer start', behavior: 'B2B deals close', contentPriority: 'HIGH' },
      { period: 'Jul – Aug', event: 'Summer holidays', behavior: 'Low B2B activity', contentPriority: 'LOW' },
      { period: 'Sep – Oct', event: 'Q4 planning, Oktoberfest', behavior: 'B2B planning', contentPriority: 'HIGH' },
      { period: 'Nov – Dec', event: 'Black Friday, Christmas markets', behavior: 'Peak consumer spending', contentPriority: 'MAXIMUM' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard', 'Girocard'],
      wallets: ['PayPal', 'Giropay', 'Apple Pay'],
      bnpl: ['Klarna', 'Billie', 'RatePay'],
      bank: ['SEPA', 'Lastschrift', 'Sofort'],
    },
    searchBehavior: {
      mobilePercent: 55,
      buyingDays: 45,
      languageMix: { en: 10, local: 90 },
      internetPenetration: 94,
      ecommercePenetration: 82,
    },
    industries: {
      saas: { aovUSD: 450, cvr: 0.030, cacUSD: 220, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based', 'enterprise'] },
      blog: { aovUSD: 12, cvr: 0.013, cacUSD: 6, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 80, cvr: 0.024, cacUSD: 22, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // SINGAPORE
  // ══════════════════════════════════════════════════════════════
  sg: {
    code: 'sg',
    name: 'Singapore',
    nameLocal: 'Singapore',
    region: 'apac',
    currency: { code: 'SGD', symbol: 'S$', rateToUSD: 1.34, locale: 'en-SG' },
    languages: { primary: 'en', secondary: ['zh', 'ms'], localSearchPercent: 30 },
    publishers: [
      { name: 'e27', domain: 'e27.co', da: 68, language: 'en', sector: 'tech', whatWorks: 'Startup and tech news' },
      { name: 'Vulcan Post SG', domain: 'vulcanpost.com', da: 68, language: 'en', sector: 'business', whatWorks: 'Business and startup media' },
      { name: 'Tech in Asia', domain: 'techinasia.com', da: 78, language: 'en', sector: 'tech', whatWorks: 'Asia tech news' },
      { name: 'Straits Times Tech', domain: 'straitstimes.com/tech', da: 90, language: 'en', sector: 'general', whatWorks: 'Mainstream tech news' },
      { name: 'The Business Times', domain: 'businesstimes.com.sg', da: 82, language: 'en', sector: 'business', whatWorks: 'Business news' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 'e27.co', da: 68, type: 'news', difficulty: 'easy' },
          { domain: 'techinasia.com', da: 78, type: 'news', difficulty: 'medium' },
          { domain: 'vulcanpost.com', da: 68, type: 'news', difficulty: 'easy' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'vulcanpost.com', da: 68, type: 'news', difficulty: 'easy' },
          { domain: 'techinasia.com', da: 78, type: 'news', difficulty: 'medium' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'e27.co', da: 68, type: 'news', difficulty: 'easy' },
          { domain: 'businesstimes.com.sg', da: 82, type: 'news', difficulty: 'hard' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'Tech in Asia', domain: 'techinasia.com', da: 78, strength: 'Asia tech authority', weakness: 'Paywalled content' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 'e27', domain: 'e27.co', da: 68, strength: 'Startup coverage', weakness: 'No SEO tutorials' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'Vulcan Post SG', domain: 'vulcanpost.com', da: 68, strength: 'Business stories', weakness: 'No seller insights' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'PDPA (Personal Data Protection Act 2012)',
        authority: 'Personal Data Protection Commission (PDPC)',
        requirements: ['Consent for data collection', 'Privacy policy', 'Data breach notification'],
      },
      tax: {
        framework: 'GST 9%',
        vat: 9,
        eInvoicing: 'InvoiceNow (Peppol) mandatory phased rollout',
      },
      businessRegistration: {
        authority: 'ACRA (Accounting and Corporate Regulatory Authority)',
      },
      compliance: ['MAS regulations (financial)', 'IMDA content guidelines'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'Chinese New Year', behavior: 'Peak retail, family spending', contentPriority: 'MAXIMUM' },
      { period: 'Mar – Apr', event: 'Q1 close, Good Friday', behavior: 'B2B deals close', contentPriority: 'MEDIUM' },
      { period: 'May – Jun', event: 'Hari Raya, mid-year holidays', behavior: 'B2B slowdown, retail peak', contentPriority: 'HIGH' },
      { period: 'Jul – Aug', event: 'National Day (Aug 9), summer', behavior: 'National celebration, some slowdown', contentPriority: 'HIGH' },
      { period: 'Sep – Oct', event: 'Q3 close, F1 Grand Prix', behavior: 'B2B deals close, high-profile events', contentPriority: 'HIGH' },
      { period: 'Nov – Dec', event: 'Black Friday, Christmas, year-end', behavior: 'Peak consumer spending', contentPriority: 'MAXIMUM' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard', 'Amex'],
      wallets: ['PayNow', 'GrabPay', 'Apple Pay'],
      bnpl: ['Atome', 'SPayLater'],
      bank: ['FAST', 'GIRO', 'PayNow'],
    },
    searchBehavior: {
      mobilePercent: 65,
      buyingDays: 38,
      languageMix: { en: 70, local: 30 },
      internetPenetration: 96,
      ecommercePenetration: 78,
    },
    industries: {
      saas: { aovUSD: 350, cvr: 0.032, cacUSD: 180, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based', 'enterprise'] },
      blog: { aovUSD: 10, cvr: 0.013, cacUSD: 5, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 60, cvr: 0.024, cacUSD: 18, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // SAUDI ARABIA
  // ══════════════════════════════════════════════════════════════
  sa: {
    code: 'sa',
    name: 'Saudi Arabia',
    nameLocal: 'المملكة العربية السعودية',
    region: 'mena',
    currency: { code: 'SAR', symbol: 'SAR ', rateToUSD: 3.75, locale: 'ar-SA' },
    languages: { primary: 'ar', secondary: ['en'], localSearchPercent: 75 },
    publishers: [
      { name: 'Arab News', domain: 'arabnews.com', da: 82, language: 'en', sector: 'general', whatWorks: 'English news' },
      { name: 'Saudi Gazette', domain: 'saudigazette.com.sa', da: 75, language: 'en', sector: 'general', whatWorks: 'English news' },
      { name: 'Wamda', domain: 'wamda.com', da: 68, language: 'en', sector: 'tech', whatWorks: 'Startup and tech news' },
      { name: 'Al Riyadh', domain: 'alriyadh.com', da: 78, language: 'local', sector: 'general', whatWorks: 'Arabic news' },
      { name: 'Okaz', domain: 'okaz.com.sa', da: 76, language: 'local', sector: 'general', whatWorks: 'Arabic news' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 'wamda.com', da: 68, type: 'news', difficulty: 'easy' },
          { domain: 'arabnews.com', da: 82, type: 'news', difficulty: 'medium' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'arabnews.com', da: 82, type: 'news', difficulty: 'medium' },
          { domain: 'saudigazette.com.sa', da: 75, type: 'news', difficulty: 'easy' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'arabnews.com', da: 82, type: 'news', difficulty: 'medium' },
          { domain: 'wamda.com', da: 68, type: 'news', difficulty: 'easy' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'Wamda', domain: 'wamda.com', da: 68, strength: 'MENA startup coverage', weakness: 'No Arabic' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 'Arab News', domain: 'arabnews.com', da: 82, strength: 'English news', weakness: 'No SEO content' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'Noon KSA', domain: 'noon.com', da: 78, strength: 'Local marketplace', weakness: 'No seller insights' },
          { name: 'Amazon.sa', domain: 'amazon.sa', da: 85, strength: 'Global trust', weakness: 'No local seller data' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'PDPL (Personal Data Protection Law)',
        authority: 'Saudi Data & AI Authority (SDAIA)',
        requirements: ['Consent for data collection', 'Data residency', 'Breach notification'],
      },
      tax: {
        framework: 'VAT 15%',
        vat: 15,
        eInvoicing: 'ZATCA e-invoicing mandatory',
      },
      businessRegistration: {
        authority: 'Ministry of Commerce (MISA)',
      },
      compliance: ['Sharia compliance', 'SAGIA (investment)', 'Nitaqat (Saudization)'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'New Year, winter', behavior: 'B2B planning', contentPriority: 'MEDIUM' },
      { period: 'Mar – Apr', event: 'Ramadan + Eid al-Fitr', behavior: 'Reduced corporate activity', contentPriority: 'MEDIUM' },
      { period: 'May – Jun', event: 'Pre-summer, Q2 close', behavior: 'B2B deals close', contentPriority: 'HIGH' },
      { period: 'Jul – Aug', event: 'Summer holidays', behavior: 'Low B2B activity', contentPriority: 'LOW' },
      { period: 'Sep – Oct', event: 'National Day (Sep 23), autumn', behavior: 'Celebration, Q3 close', contentPriority: 'HIGH' },
      { period: 'Nov – Dec', event: 'Year-end, winter', behavior: 'Year-end procurement', contentPriority: 'HIGH' },
    ],
    payments: {
      cards: ['Mada', 'Visa', 'Mastercard'],
      wallets: ['STC Pay', 'Apple Pay'],
      bnpl: ['Tabby', 'Tamara'],
      bank: ['SADAD', 'SARIE', 'SWIFT'],
    },
    searchBehavior: {
      mobilePercent: 75,
      buyingDays: 40,
      languageMix: { en: 25, local: 75 },
      internetPenetration: 96,
      ecommercePenetration: 65,
    },
    industries: {
      saas: { aovUSD: 250, cvr: 0.030, cacUSD: 120, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based', 'enterprise'] },
      blog: { aovUSD: 10, cvr: 0.012, cacUSD: 5, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 60, cvr: 0.023, cacUSD: 18, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // PAKISTAN
  // ══════════════════════════════════════════════════════════════
  pk: {
    code: 'pk',
    name: 'Pakistan',
    nameLocal: 'پاکستان',
    region: 'asia',
    currency: { code: 'PKR', symbol: 'PKR ', rateToUSD: 278, locale: 'en-PK' },
    languages: { primary: 'en', secondary: ['ur'], localSearchPercent: 40 },
    publishers: [
      { name: 'TechJuice', domain: 'techjuice.pk', da: 68, language: 'en', sector: 'tech', whatWorks: 'Tech and startup news' },
      { name: 'Dawn Business', domain: 'dawn.com/business', da: 82, language: 'en', sector: 'business', whatWorks: 'Business news' },
      { name: 'ProPakistani', domain: 'propakistani.pk', da: 62, language: 'en', sector: 'tech', whatWorks: 'Telecom and tech news' },
      { name: 'The Express Tribune', domain: 'tribune.com.pk', da: 78, language: 'en', sector: 'general', whatWorks: 'News' },
      { name: 'Jang', domain: 'jang.com.pk', da: 74, language: 'local', sector: 'general', whatWorks: 'Urdu news' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 'techjuice.pk', da: 68, type: 'news', difficulty: 'easy' },
          { domain: 'propakistani.pk', da: 62, type: 'news', difficulty: 'easy' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'techjuice.pk', da: 68, type: 'news', difficulty: 'easy' },
          { domain: 'propakistani.pk', da: 62, type: 'news', difficulty: 'easy' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'propakistani.pk', da: 62, type: 'news', difficulty: 'easy' },
          { domain: 'techjuice.pk', da: 68, type: 'news', difficulty: 'easy' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'TechJuice', domain: 'techjuice.pk', da: 68, strength: 'Pakistani tech news', weakness: 'No SaaS comparisons' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 'ProPakistani', domain: 'propakistani.pk', da: 62, strength: 'Tech news', weakness: 'No monetization guides' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'Daraz PK', domain: 'daraz.pk', da: 72, strength: 'Marketplace', weakness: 'No seller insights' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'PDPB (Personal Data Protection Bill - draft)',
        authority: 'Ministry of IT & Telecom',
        requirements: ['Consent for data collection', 'Privacy policy (emerging)'],
      },
      tax: {
        framework: 'Sales tax 18% (varies by province)',
        vat: 18,
        eInvoicing: 'IRIS (FBR) e-invoicing emerging',
      },
      businessRegistration: {
        authority: 'SECP (Securities and Exchange Commission of Pakistan)',
      },
      compliance: ['PTA content regulations', 'SBP financial regulations'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'New Year, Q1 budgets', behavior: 'B2B planning', contentPriority: 'MEDIUM' },
      { period: 'Mar – Apr', event: 'Ramadan + Eid al-Fitr', behavior: 'Reduced corporate activity', contentPriority: 'MEDIUM' },
      { period: 'May – Jun', event: 'Pre-summer, Q2 close', behavior: 'B2B deals close', contentPriority: 'HIGH' },
      { period: 'Jul – Aug', event: 'Monsoon, Independence Day (Aug 14)', behavior: 'Celebration, some slowdown', contentPriority: 'HIGH' },
      { period: 'Sep – Oct', event: 'Q3 close, autumn', behavior: 'B2B deals close', contentPriority: 'HIGH' },
      { period: 'Nov – Dec', event: 'Year-end, winter', behavior: 'Year-end procurement', contentPriority: 'MEDIUM' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard'],
      wallets: ['JazzCash', 'Easypaisa'],
      bnpl: ['PostEx', 'QisstPay'],
      bank: ['IBFT', 'Raast', 'SWIFT'],
    },
    searchBehavior: {
      mobilePercent: 80,
      buyingDays: 60,
      languageMix: { en: 60, local: 40 },
      internetPenetration: 55,
      ecommercePenetration: 40,
    },
    industries: {
      saas: { aovUSD: 60, cvr: 0.025, cacUSD: 30, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based'] },
      blog: { aovUSD: 3, cvr: 0.010, cacUSD: 2, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 25, cvr: 0.020, cacUSD: 8, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // INDIA
  // ══════════════════════════════════════════════════════════════
  in: {
    code: 'in',
    name: 'India',
    nameLocal: 'भारत',
    region: 'asia',
    currency: { code: 'INR', symbol: '₹', rateToUSD: 83, locale: 'en-IN' },
    languages: { primary: 'en', secondary: ['hi'], localSearchPercent: 55 },
    publishers: [
      { name: 'YourStory', domain: 'yourstory.com', da: 82, language: 'en', sector: 'tech', whatWorks: 'Startup news' },
      { name: 'Inc42', domain: 'inc42.com', da: 78, language: 'en', sector: 'tech', whatWorks: 'Startup news' },
      { name: 'Economic Times Tech', domain: 'economictimes.indiatimes.com/tech', da: 90, language: 'en', sector: 'business', whatWorks: 'Business news' },
      { name: 'Amar Ujala', domain: 'amarujala.com', da: 82, language: 'local', sector: 'general', whatWorks: 'Hindi news' },
      { name: 'Dainik Bhaskar', domain: 'bhaskar.com', da: 86, language: 'local', sector: 'general', whatWorks: 'Hindi news' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 'yourstory.com', da: 82, type: 'news', difficulty: 'medium' },
          { domain: 'inc42.com', da: 78, type: 'news', difficulty: 'medium' },
          { domain: 'nasscom.in', da: 78, type: 'gov', difficulty: 'hard' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'yourstory.com', da: 82, type: 'news', difficulty: 'medium' },
          { domain: 'inc42.com', da: 78, type: 'news', difficulty: 'medium' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'yourstory.com', da: 82, type: 'news', difficulty: 'medium' },
          { domain: 'economictimes.indiatimes.com', da: 90, type: 'news', difficulty: 'hard' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'YourStory', domain: 'yourstory.com', da: 82, strength: 'Startup authority', weakness: 'No SaaS comparisons' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 'Inc42', domain: 'inc42.com', da: 78, strength: 'Startup news', weakness: 'No SEO tutorials' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'Flipkart', domain: 'flipkart.com', da: 88, strength: 'Marketplace', weakness: 'No seller insights' },
          { name: 'Amazon.in', domain: 'amazon.in', da: 90, strength: 'Global trust', weakness: 'No local seller data' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'DPDP Act 2023 (Digital Personal Data Protection)',
        authority: 'Data Protection Board of India',
        requirements: ['Consent for data collection', 'Privacy notice', 'Data breach notification'],
      },
      tax: {
        framework: 'GST 18% (varies by category)',
        vat: 18,
        eInvoicing: 'GST e-invoicing mandatory for B2B',
      },
      businessRegistration: {
        authority: 'MCA (Ministry of Corporate Affairs)',
      },
      compliance: ['RBI regulations (financial)', 'SEBI (securities)', 'TRAI (telecom)'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'New Year, Q1 budgets', behavior: 'B2B planning', contentPriority: 'HIGH' },
      { period: 'Mar – Apr', event: 'Holi, fiscal year end (Mar 31)', behavior: 'Tax and financial searches peak', contentPriority: 'MAXIMUM' },
      { period: 'May – Jun', event: 'Summer, Q2 close', behavior: 'B2B deals close', contentPriority: 'MEDIUM' },
      { period: 'Jul – Aug', event: 'Monsoon, Independence Day (Aug 15)', behavior: 'Celebration, some slowdown', contentPriority: 'MEDIUM' },
      { period: 'Sep – Oct', event: 'Navratri, Durga Puja, Diwali', behavior: 'Peak retail spending', contentPriority: 'MAXIMUM' },
      { period: 'Nov – Dec', event: 'Wedding season, year-end', behavior: 'High consumer spending', contentPriority: 'HIGH' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard', 'RuPay'],
      wallets: ['PhonePe', 'Paytm', 'Google Pay'],
      bnpl: ['Simpl', 'LazyPay', 'Amazon Pay Later'],
      bank: ['UPI', 'NEFT', 'IMPS', 'RTGS'],
    },
    searchBehavior: {
      mobilePercent: 80,
      buyingDays: 60,
      languageMix: { en: 45, local: 55 },
      internetPenetration: 55,
      ecommercePenetration: 40,
    },
    industries: {
      saas: { aovUSD: 80, cvr: 0.025, cacUSD: 40, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based'] },
      blog: { aovUSD: 4, cvr: 0.011, cacUSD: 2, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 30, cvr: 0.021, cacUSD: 10, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },

  // ══════════════════════════════════════════════════════════════
  // TURKEY
  // ══════════════════════════════════════════════════════════════
  tr: {
    code: 'tr',
    name: 'Turkey',
    nameLocal: 'Türkiye',
    region: 'europe',
    currency: { code: 'TRY', symbol: '₺', rateToUSD: 32, locale: 'tr-TR' },
    languages: { primary: 'tr', secondary: ['en'], localSearchPercent: 85 },
    publishers: [
      { name: 'Webrazzi', domain: 'webrazzi.com', da: 72, language: 'local', sector: 'tech', whatWorks: 'Turkish startup news' },
      { name: 'ShiftDelete.Net', domain: 'shiftdelete.net', da: 78, language: 'local', sector: 'tech', whatWorks: 'Tech news and reviews' },
      { name: 'Webtekno', domain: 'webtekno.com', da: 74, language: 'local', sector: 'tech', whatWorks: 'Consumer tech news' },
      { name: 'Hürriyet', domain: 'hurriyet.com.tr', da: 88, language: 'local', sector: 'general', whatWorks: 'Mainstream news' },
    ],
    backlinkSources: [
      {
        niche: 'saas',
        domains: [
          { domain: 'webrazzi.com', da: 72, type: 'news', difficulty: 'easy' },
          { domain: 'webtekno.com', da: 74, type: 'news', difficulty: 'easy' },
        ],
      },
      {
        niche: 'blog',
        domains: [
          { domain: 'webtekno.com', da: 74, type: 'news', difficulty: 'easy' },
          { domain: 'shiftdelete.net', da: 78, type: 'news', difficulty: 'medium' },
        ],
      },
      {
        niche: 'ecommerce',
        domains: [
          { domain: 'webrazzi.com', da: 72, type: 'news', difficulty: 'easy' },
          { domain: 'shiftdelete.net', da: 78, type: 'news', difficulty: 'medium' },
        ],
      },
    ],
    competitors: [
      {
        niche: 'saas',
        brands: [
          { name: 'Webrazzi', domain: 'webrazzi.com', da: 72, strength: 'Turkish startup news', weakness: 'No SaaS comparisons' },
        ],
      },
      {
        niche: 'blog',
        brands: [
          { name: 'Webtekno', domain: 'webtekno.com', da: 74, strength: 'Consumer tech', weakness: 'No monetization guides' },
        ],
      },
      {
        niche: 'ecommerce',
        brands: [
          { name: 'Trendyol', domain: 'trendyol.com', da: 82, strength: 'Marketplace', weakness: 'No seller insights' },
          { name: 'Hepsiburada', domain: 'hepsiburada.com', da: 78, strength: 'Marketplace', weakness: 'No local seller data' },
        ],
      },
    ],
    regulations: {
      dataPrivacy: {
        law: 'KVKK (Kişisel Verilerin Korunması Kanunu)',
        authority: 'KVKK Authority',
        requirements: ['Consent for data collection', 'Privacy notice', 'Data breach notification'],
      },
      tax: {
        framework: 'VAT 20%',
        vat: 20,
        eInvoicing: 'e-Fatura mandatory for B2B',
      },
      businessRegistration: {
        authority: 'Trade Registry Gazette (Ticaret Sicil Gazetesi)',
      },
      compliance: ['BDDK financial regulations', 'BTK telecom regulations'],
    },
    calendar: [
      { period: 'Jan – Feb', event: 'New Year, Q1 budgets', behavior: 'B2B planning', contentPriority: 'MEDIUM' },
      { period: 'Mar – Apr', event: 'Ramadan + Eid al-Fitr', behavior: 'Reduced corporate activity', contentPriority: 'MEDIUM' },
      { period: 'May – Jun', event: 'Pre-summer, Q2 close', behavior: 'B2B deals close', contentPriority: 'HIGH' },
      { period: 'Jul – Aug', event: 'Summer, Kurban Bayramı', behavior: 'Holiday, low activity', contentPriority: 'LOW' },
      { period: 'Sep – Oct', event: 'Q3 close, autumn', behavior: 'B2B deals close', contentPriority: 'HIGH' },
      { period: 'Nov – Dec', event: 'Black Friday, New Year', behavior: 'Peak consumer spending', contentPriority: 'MAXIMUM' },
    ],
    payments: {
      cards: ['Visa', 'Mastercard', 'Troy'],
      wallets: ['Papara', 'ininal', 'Apple Pay'],
      bnpl: ['Alışgidiş', 'Hepsipay'],
      bank: ['FAST', 'EFT', 'Havale'],
    },
    searchBehavior: {
      mobilePercent: 72,
      buyingDays: 42,
      languageMix: { en: 15, local: 85 },
      internetPenetration: 88,
      ecommercePenetration: 65,
    },
    industries: {
      saas: { aovUSD: 150, cvr: 0.028, cacUSD: 70, primaryKPIs: ['MRR', 'Trial-to-Paid %', 'CAC', 'Churn'], monetization: ['subscription', 'seat-based'] },
      blog: { aovUSD: 6, cvr: 0.012, cacUSD: 3, primaryKPIs: ['RPM', 'Affiliate CVR', 'Sessions', 'EPMV'], monetization: ['display ads', 'affiliate', 'sponsored'] },
      ecommerce: { aovUSD: 40, cvr: 0.022, cacUSD: 12, primaryKPIs: ['AOV', 'Repeat Rate', 'Cart Abandonment', 'ROAS'], monetization: ['product sales', 'subscription'] },
    },
  },
};

// ────────────────────────────────────────────────────────────────
// HELPER FUNCTIONS
// ────────────────────────────────────────────────────────────────

/**
 * Get country data by code
 */
export function getCountryData(code: string): CountryData {
  const data = countriesData[code.toLowerCase()];
  if (!data) throw new Error(`Unsupported country: ${code}`);
  return data;
}

/**
 * Get publishers for a country
 */
export function getPublishers(code: string): Publisher[] {
  return getCountryData(code).publishers;
}

/**
 * Get backlink sources for a country + niche
 */
export function getBacklinkSources(code: string, niche: string): BacklinkSource[] {
  const country = getCountryData(code);
  const nicheLower = niche.toLowerCase();
  const sources = country.backlinkSources.find(b => 
    nicheLower.includes(b.niche) || b.niche.includes(nicheLower)
  );
  return sources?.domains || country.backlinkSources[0]?.domains || [];
}

/**
 * Get competitors for a country + niche
 */
export function getCompetitors(code: string, niche: string): Competitor[] {
  const country = getCountryData(code);
  const nicheLower = niche.toLowerCase();
  const comps = country.competitors.find(c => 
    nicheLower.includes(c.niche) || c.niche.includes(nicheLower)
  );
  return comps?.brands || country.competitors[0]?.brands || [];
}

/**
 * Get industry benchmarks for a country + industry
 */
export function getIndustryBenchmarks(code: string, industry: 'saas' | 'blog' | 'ecommerce'): IndustryBenchmark {
  return getCountryData(code).industries[industry];
}

/**
 * Detect industry from niche string
 */
export function detectIndustry(niche: string): 'saas' | 'blog' | 'ecommerce' {
  const n = niche.toLowerCase();
  if (n.includes('saas') || n.includes('software') || n.includes('crm') || n.includes('ai tool') || n.includes('hosting')) return 'saas';
  if (n.includes('blog') || n.includes('content') || n.includes('seo') || n.includes('writing')) return 'blog';
  if (n.includes('ecommerce') || n.includes('shop') || n.includes('product') || n.includes('store')) return 'ecommerce';
  return 'saas'; // Default
}

/**
 * Get all supported country codes
 */
export function getSupportedCountries(): string[] {
  return Object.keys(countriesData);
}

/**
 * Get country name by code
 */
export function getCountryName(code: string): string {
  return countriesData[code.toLowerCase()]?.name || code;
}

/**
 * Get currency info by code
 */
export function getCurrencyInfo(code: string): { code: string; symbol: string; rateToUSD: number; locale: string } {
  return getCountryData(code).currency;
}
