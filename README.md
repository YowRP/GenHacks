# Count Me In

Find a plan everyone can say yes to. Count Me In helps friends in Singapore pick an outing, review changes together, and see how to get to the meetup point.

## Run locally

Use Node.js 22.13 or newer.

```sh
npm ci
npm run preview:local
```

Open [Count Me In](http://127.0.0.1:3301/). The preview runs the built Worker with a temporary SQLite database. Guest links work in other tabs on this computer. Restarting the preview clears its meetups.

For live travel conditions, add an [LTA DataMall Account Key](https://datamall.lta.gov.sg/content/datamall/en/request-for-api.html) as `LTA_DATAMALL_ACCOUNT_KEY` in the project's ignored `.env.local` file before starting the preview.

For dated OneMap routes, set a server-side `ONEMAP_ROUTING_TOKEN` or the project's `ONEMAP_API_EMAIL` and `ONEMAP_API_PASSWORD` in the same private file. OneMap tokens last three days. The server can renew a token when account credentials are configured. [OneMap routing and authentication](https://www.onemap.gov.sg/apidocs/authentication)

For live restaurant discovery, add `GOOGLE_PLACES_API_KEY` to the same private file and to the hosted app’s server-side secrets. Enable Places API (New) on the key. The planner searches near the outing area and offers a replacement when the returned hours and price fit the group’s constraints. [Google Places API setup](https://developers.google.com/maps/documentation/places/web-service/get-api-key)

## Rehearse the five-person outing

1. Create an **Activity and meal** outing for a Saturday with four guests. Open each guest link in a separate tab.
2. Keep the S$55 budget and the 6:15 pm to 9:15 pm windows. Choose **Hands-on crafts** for one guest and **Relaxed and unhurried** for another; leave the essential requirements unchecked for this rehearsal.
3. As host, click **Find an outing**. Then, as any participant, submit **Make dinner cheaper, but keep the activity.** The estimated total changes from S$53.50 to S$46.50 per person. The craft and its start time stay locked.
4. Approve the revised version as the host and all four guests. The rendezvous is Dhoby Ghaut MRT Exit A.
5. In the group journey map, share a starting station from one guest tab and refresh another tab to see it. Stop sharing to remove the station from the group map.

The catalogue covers Dhoby Ghaut and Clarke Quay. The planner filters by each person's availability, budget, and essential requirements, then ranks eligible plans by group preference fit and estimated travel. It links to venue information and labels prices, walking times, and fares as estimates. Date-specific opening exceptions and session availability are not checked automatically. The revision field currently supports one action: finding a cheaper meal while keeping the activity and its start time.

When a sheltered option fits the group's limits, the review shows it alongside the NEA forecast. Use it for a new vote before confirmation. The sheltered itinerary uses Plaza Singapura's Basement 2 MRT link and venues within the mall.

Starting MRT stations and departure advice are only shared on the group map when each person opts in. The meetup view includes personal travel estimates, directions, and an MRT disruption simulation.

The station picker covers 146 MRT stations operating on 7 December 2026. Station pins use a representative public exit from the [LTA MRT Station Exit dataset](https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view), accessed on 7 December 2026 under the [Singapore Open Data Licence](https://data.gov.sg/open-data-licence). The planner estimates travel from station connections, train hops and transfer time. The dated group map can check trips with OneMap when configured.

## Build the Worker

```sh
npm ci
npm run build:worker
```

The build outputs the client in `dist/` and the entry point at `dist/server/index.js`. Bind a Cloudflare D1 database as `DB` and apply the SQL files in `drizzle/` in order.

Set the same OneMap and LTA settings as server-side secrets for a deployed Worker. Sample departure estimates and Google Maps directions are available while services are disconnected.
