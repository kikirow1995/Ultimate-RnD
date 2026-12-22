/**
 * A built-in sample document so people can see what the app produces before spending any
 * API credit (offered during onboarding and on an empty home screen). Every figure is
 * calculated from the formulas it shows; the sources are real reference pages.
 */
import type { Doc, Source } from '@/types';
import { createDoc, ensureFolderPath } from '@/db/repo';
import { SAMPLE_TAG } from './sampleTag';

const SOURCES: Source[] = [
  { n: 1, url: 'https://en.wikipedia.org/wiki/Compound_interest', title: 'Compound interest', site: 'Wikipedia', cited: true },
  {
    n: 2,
    url: 'https://www.investor.gov/financial-tools-calculators/calculators/compound-interest-calculator',
    title: 'Compound Interest Calculator',
    site: 'Investor.gov (U.S. SEC)',
    cited: true,
  },
  { n: 3, url: 'https://en.wikipedia.org/wiki/Rule_of_72', title: 'Rule of 72', site: 'Wikipedia', cited: true },
  { n: 4, url: 'https://en.wikipedia.org/wiki/E_(mathematical_constant)', title: 'e (mathematical constant)', site: 'Wikipedia', cited: true },
  { n: 5, url: 'https://en.wikipedia.org/wiki/Liber_Abaci', title: 'Liber Abaci', site: 'Wikipedia', cited: true },
  { n: 6, url: 'https://en.wikipedia.org/wiki/Annual_percentage_yield', title: 'Annual percentage yield', site: 'Wikipedia', cited: true },
];

const CONTENT = String.raw`> [!NOTE]
> This is a sample document that shows what Ultimate R&D creates. Every figure is a worked example calculated from the formulas below, not a forecast or financial advice.

## The idea in one minute

Compound interest means you earn interest on your interest. Each period, the interest is added to the balance, so the next period’s interest is calculated on a bigger number [1]. Over short periods the effect is small; over decades it dominates.

${'```'}stats
{"items":[{"label":"$10,000 after 30 years at 7%","value":"$76,123","note":"Yearly compounding [1]"},{"label":"Share of that balance that is growth","value":"86.9%","sentiment":"positive"},{"label":"Time to double at 7%","value":"10.2 years","note":"Rule of 72 says 10.3 [3]"},{"label":"APY of 6% compounded monthly","value":"6.17%","note":"[6]"}]}
${'```'}

${'```'}mermaid
flowchart LR
  A[Deposit] --> B[Earn interest]
  B --> C[Interest is added to the balance]
  C --> D[A bigger balance earns more interest]
  D --> B
${'```'}

## The formula

With a starting amount $P$, a yearly rate $r$, $n$ compounding periods per year and $t$ years, the final amount is [1]:

$$A = P\left(1 + \frac{r}{n}\right)^{nt}$$

When interest is added continuously, the formula becomes $A = Pe^{rt}$, where $e \approx 2.71828$ [4].

## Time does the heavy lifting

The rate matters, but time matters more. At 7% a deposit roughly doubles every decade, so the last ten years add more than the first twenty.

${'```'}chart
{"type":"line","title":"Growth of $10,000 with yearly compounding","valuePrefix":"$","decimals":0,"xLabel":"Years","x":["0","5","10","15","20","25","30"],"series":[{"name":"4% a year","data":[10000,12167,14802,18009,21911,26658,32434]},{"name":"7% a year","data":[10000,14026,19672,27590,38697,54274,76123]},{"name":"10% a year","data":[10000,16105,25937,41772,67275,108347,174494]}],"source":"Calculated with A = P(1 + r)^t [1]"}
${'```'}

> [!INSIGHT]
> After 30 years at 7%, only $10,000 of the $76,123 balance is your own money. The other 86.9% is growth on growth.

${'```'}chart
{"type":"donut","title":"What $10,000 becomes after 30 years at 7%","valuePrefix":"$","decimals":0,"data":[{"name":"Your deposit","value":10000},{"name":"Compound growth","value":66123}],"source":"Calculated [1]"}
${'```'}

The heatmap shows the same effect across rates and time horizons. Moving right (more time) changes the outcome as much as moving down (a higher rate).

${'```'}chart
{"type":"heatmap","title":"Value of $10,000 by rate and time","valuePrefix":"$","unit":"k","decimals":1,"x":["10 years","20 years","30 years","40 years"],"y":["3%","5%","7%","9%"],"matrix":[[13.4,18.1,24.3,32.6],[16.3,26.5,43.2,70.4],[19.7,38.7,76.1,149.7],[23.7,56.0,132.7,314.1]],"source":"Calculated with A = P(1 + r)^t [1]"}
${'```'}

## Try your own numbers

Regular deposits compound too. Adjust the inputs to see how starting amount, monthly saving, rate and time combine. The U.S. SEC offers a similar calculator [2].

${'```'}calculator
{"title":"Savings growth calculator","description":"Monthly compounding, deposits at the end of each month.","inputs":[{"id":"principal","label":"Starting amount","value":10000,"min":0,"max":100000,"step":1000,"prefix":"$","kind":"slider"},{"id":"monthly","label":"Monthly deposit","value":200,"min":0,"max":3000,"step":50,"prefix":"$","kind":"slider"},{"id":"rate","label":"Yearly rate","value":7,"min":0,"max":15,"step":0.5,"unit":"%","kind":"slider"},{"id":"years","label":"Years","value":30,"min":1,"max":50,"step":1,"kind":"slider"}],"outputs":[{"id":"total","label":"Final balance","formula":"if(rate == 0, principal + monthly * years * 12, principal * (1 + rate / 1200) ^ (years * 12) + monthly * ((1 + rate / 1200) ^ (years * 12) - 1) / (rate / 1200))","prefix":"$","decimals":0,"highlight":true},{"id":"paidIn","label":"You paid in","formula":"principal + monthly * years * 12","prefix":"$","decimals":0},{"label":"Growth","formula":"total - paidIn","prefix":"$","decimals":0},{"label":"Share that is growth","formula":"if(total > 0, (total - paidIn) / total * 100, 0)","unit":"%","decimals":1}],"note":"With the defaults the final balance is $325,159, of which $243,159 is growth."}
${'```'}

## The rule of 72

Divide 72 by the yearly rate to estimate how many years it takes to double your money. The shortcut is close to the exact answer for everyday rates [3].

${'```'}datatable
{"title":"Years to double: exact vs rule of 72","columns":[{"key":"rate","label":"Yearly rate","type":"percent"},{"key":"exact","label":"Exact","type":"number","unit":"years","decimals":1,"bar":true},{"key":"rule","label":"Rule of 72","type":"number","unit":"years","decimals":1}],"rows":[{"rate":1,"exact":69.7,"rule":72},{"rate":2,"exact":35,"rule":36},{"rate":3,"exact":23.4,"rule":24},{"rate":4,"exact":17.7,"rule":18},{"rate":5,"exact":14.2,"rule":14.4},{"rate":6,"exact":11.9,"rule":12},{"rate":7,"exact":10.2,"rule":10.3},{"rate":8,"exact":9,"rule":9},{"rate":9,"exact":8,"rule":8},{"rate":10,"exact":7.3,"rule":7.2},{"rate":12,"exact":6.1,"rule":6}],"sortBy":"rate","sortDir":"asc","source":"Exact = ln 2 / ln(1 + r) [3]"}
${'```'}

## How often interest is added

More frequent compounding helps, but far less than people expect. On $10,000 at 6% for 10 years, moving from yearly to daily compounding adds about $312. This is why savings accounts quote the APY, which already includes the effect of compounding within the year [6].

${'```'}chart
{"type":"bar","title":"$10,000 at 6% for 10 years, by compounding frequency","valuePrefix":"$","decimals":0,"x":["Yearly","Quarterly","Monthly","Daily","Continuous"],"series":[{"name":"Final balance","data":[17908,18140,18194,18220,18221]}],"source":"Calculated with A = P(1 + r/n)^(nt) and Pe^(rt) [1], [4]"}
${'```'}

## It works against you on debt

> [!WARNING]
> Compounding is symmetrical. Unpaid interest on a credit card or loan is added to what you owe and then charged interest itself, so high-interest debt grows just as relentlessly [1].

${'```'}proscons
{"items":[{"name":"Paying off high-interest debt","pros":["A guaranteed return equal to the interest you stop paying","Lower monthly costs and less risk"],"cons":["The money is no longer easy to access"],"verdict":"Usually comes first when the debt costs more than investments are expected to earn"},{"name":"Investing for the long term","pros":["Compounding has decades to work","Higher expected returns than cash savings"],"cons":["Returns are not guaranteed and can be negative for years"],"verdict":"Best for money you will not need for many years"}]}
${'```'}

## A short history

${'```'}timeline
{"items":[{"date":"1202","title":"Liber Abaci","description":"Fibonacci’s book of commercial arithmetic, with problems on interest and investment, spreads Hindu–Arabic numerals in Europe [5]."},{"date":"1494","title":"The rule of 72 in print","description":"Luca Pacioli’s Summa de arithmetica contains an early reference to the rule [3]."},{"date":"1613","title":"A whole book on compounding","description":"Richard Witt’s Arithmeticall Questions is devoted entirely to compound interest [1]."},{"date":"1683","title":"The discovery of e","description":"Jacob Bernoulli finds the constant e while studying interest compounded ever more often [4].","highlight":true}]}
${'```'}

## Questions people ask

${'```'}faq
{"items":[{"q":"What is the difference between APR and APY?","a":"APR is the plain yearly rate. APY includes the effect of compounding within the year, so 6% compounded monthly is an APY of about 6.17% [6]."},{"q":"Does compounding frequency matter much?","a":"Less than the rate and the time. Moving from yearly to daily compounding on $10,000 at 6% for 10 years adds about $312 [1]."},{"q":"Is the rule of 72 exact?","a":"No, it is a mental shortcut. It is very close for rates between about 6% and 10% [3]."}]}
${'```'}

## Check what you learned

${'```'}flashcards
{"title":"Key terms","cards":[{"front":"Principal","back":"The amount you start with, before any interest."},{"front":"Compound interest","back":"Interest calculated on the principal plus all interest already added."},{"front":"APY","back":"Annual percentage yield: the yearly return including compounding within the year."},{"front":"Rule of 72","back":"72 divided by the yearly rate gives the approximate years to double."},{"front":"e","back":"About 2.71828: the limit of compounding more and more often, found by Jacob Bernoulli in 1683."}]}
${'```'}

${'```'}quiz
{"title":"Quick quiz","questions":[{"q":"Roughly how long does money take to double at 8% a year?","options":["6 years","9 years","12 years","18 years"],"answer":1,"explanation":"72 / 8 = 9 years, and the exact answer is 9.0 years [3]."},{"q":"Which change adds the most to a 30-year savings plan?","options":["Compounding daily instead of monthly","Starting ten years earlier","Choosing an account that compounds quarterly"],"answer":1,"explanation":"Extra time multiplies growth; frequency changes it only slightly."},{"q":"What does APY include that APR does not?","options":["Fees","Compounding within the year","Inflation"],"answer":1,"explanation":"APY reflects how often interest is added during the year [6]."}]}
${'```'}

> [!TIP]
> The simplest way to benefit is to start early and automate regular deposits, so time can do the work.
`;

export const SAMPLE_DOC: Pick<Doc, 'title' | 'subtitle' | 'emoji' | 'hue' | 'summary' | 'takeaways' | 'tags' | 'content' | 'sources' | 'kind'> = {
  title: 'How compound interest builds wealth',
  subtitle: 'The maths of long-term saving, with charts and a calculator to try your own numbers',
  emoji: '💹',
  hue: 152,
  summary:
    'Compound interest means earning interest on earlier interest. This sample report explains the formula, shows how rate, time and compounding frequency change the outcome, and includes a calculator for your own numbers.',
  takeaways: [
    'Time is the most powerful ingredient: at 7% a year, money roughly doubles every 10 years.',
    'After 30 years at 7%, about 87% of the balance is growth rather than deposits.',
    'Compounding frequency matters far less than the rate and how long you stay invested.',
    'The same maths works against you on high-interest debt.',
  ],
  tags: ['finance', 'investing', 'maths', SAMPLE_TAG],
  content: CONTENT,
  sources: SOURCES,
  kind: 'research',
};

/** Add the sample document to a "Samples" folder. Resolves with the new doc. */
export async function addSampleDocument(): Promise<Doc> {
  const folderId = await ensureFolderPath(['Samples'], { createdBy: 'user', emojis: ['🧪'] });
  return createDoc({ ...SAMPLE_DOC, folderId, status: 'ready', meta: { topic: 'Compound interest', generatedAt: Date.now() } });
}
