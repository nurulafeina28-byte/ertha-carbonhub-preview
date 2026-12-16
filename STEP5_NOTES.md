# Step 5: Enterprise dashboard and insights

## What you can see now
The **Dashboard** has a new **At a glance** section above the existing GHG inventory charts. You can pick the reporting period it shows. The existing inventory figures, filters and charts are unchanged.

- **Environment (approved data only):**
  - Energy used (MWh) adds approved grid electricity, solar used on site and fuel energy from bills. If fuel energy (GJ) is not reported yet, the tile says so.
  - Water withdrawn and consumed (m3).
  - Waste generated (t) and the share diverted from disposal.
- **Workload:** records waiting for review (and how many days the oldest has waited), drafts not yet submitted, and records needing clarification.
- **Targets:** each active target with a progress bar, on track or behind the straight-line path, and what the forecast trend says. Forecasts are labelled as forecasts.
- **Frameworks** chosen for the client, linked to the Frameworks page.
- **Initiatives:** how many there are, how many are completed, and the expected reduction (labelled as an estimate).
- **Insights:** a short list of things worth checking, each with a plain explanation and a link to the right page.

## How the insights work (free, no AI service)
They use simple statistics on the client's own data. No external or paid service is involved, and no data leaves the server.

| Insight | How it is found |
|---|---|
| Unusual monthly value | The month is far from the usual level for that meter or series (median and median absolute deviation, modified z-score above 3.5; needs at least 6 months) |
| Big change between periods | Approved emissions by scope or category changed by 25% or more between the two latest periods that both have approved data |
| Biggest source | One category is 40% or more of approved emissions, so it is the main lever for reductions |
| Missing months | Monthly Scope 1 or 2 series with months that have no data |
| Review backlog | Records waiting more than 14 days for review, records needing clarification, and drafts |
| Target trend | An active target that is behind its path, or whose trend misses it |

Insights are **prompts to check, not conclusions**. They never change or delete data, and the page says so.

## Security
Both new data endpoints are read-only. Each client sees only its own summary. The API test also confirms that loading insights writes nothing to the database.

## Tests (all passing)
Unit 53 (3 new), database security 305, API workflow 63 (1 new), browser UI 76 (2 new), standalone 22, secrets 7, and the one-command demo check.

One existing browser check (wrong password shows an error) failed once because of a timing race with Next.js's page announcer. It passed on the re-run, and I made that check wait for the actual error text so it is no longer flaky.

## Later, only with your permission
An optional AI service could write longer explanations of the insights. It is not included, because it would be a paid service.
