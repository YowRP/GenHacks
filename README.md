# Count Me In

Find a plan everyone can say yes to. Count Me In helps friends in Singapore pick an outing, review changes together, and see how to get to the meetup point.

[Plan an outing](https://count-me-in-genhacks.aiden0410y.chatgpt.site/) · [Try the interactive story](https://count-me-in-genhacks.aiden0410y.chatgpt.site/#demo) · [Explore five MRT journeys](https://count-me-in-genhacks.aiden0410y.chatgpt.site/#sample/five)

## Try it in a minute

Open **Try the demo**, cast the final vote and see the tally. Keep the art class, switch dinner and approve the new estimate. Simulate an 18-minute Circle Line delay, then choose the backup route. No account, invitations or real group data are needed. Use the progress bar to revisit a chapter.

The story uses fictional participants and a scripted vote. Its itinerary and prices are checked against the same Worker that serves the planner. The travel engine calculates the sample arrival times. In this example the estimated cost falls from S$53.50 to S$46.50 per person. The backup changes the simulated arrival from 18:58 to 18:43 for an 18:45 meetup. These are example estimates.

## Run locally

Use Node.js 22.13 or newer.

```sh
npm ci
npm run preview:local
```

Open [Count Me In](http://127.0.0.1:3301/). The preview runs the built Worker with a temporary SQLite database. Guest links work in other tabs on this computer. Restarting the preview clears its meetups.

Choose **Explore sample maps** in the demo to explore a custom trip, a solo trip or a five-person journey without creating invitations. For a quick meetup without a Google Places key, the planner checks whether the free meeting point at Plaza Singapura fits the group's travel and availability. The host still confirms the meetup. Run `node --test` to exercise the five-person outing, vote and revision, chat access, station sharing, backup route and quick meetup fallback.

For live travel conditions, add an [LTA DataMall Account Key](https://datamall.lta.gov.sg/content/datamall/en/request-for-api.html) as `LTA_DATAMALL_ACCOUNT_KEY` in the project's ignored `.env.local` file before starting the preview.

For dated OneMap routes, set a server-side `ONEMAP_ROUTING_TOKEN` or the project's `ONEMAP_API_EMAIL` and `ONEMAP_API_PASSWORD` in the same private file. OneMap tokens last three days. The server can renew a token when account credentials are configured. [OneMap routing and authentication](https://www.onemap.gov.sg/apidocs/authentication)

For live restaurant discovery, add `GOOGLE_PLACES_API_KEY` to the same private file and to the hosted app’s server-side secrets. Enable Places API (New) on the key. The planner searches near the outing area and offers a replacement when the returned hours and price fit the group’s constraints. [Google Places API setup](https://developers.google.com/maps/documentation/places/web-service/get-api-key)

For optional Google Calendar checks, enable Calendar API in Google Cloud and create a Web application OAuth client. Add the hosted Site origin and the local preview origin (such as `http://127.0.0.1:3301`) as authorized JavaScript origins. Set the public client ID as `GOOGLE_CALENDAR_CLIENT_ID` in the Site environment and in `.env.local` for local testing. If the consent screen is in testing mode, add the accounts that will test it. [Google OAuth configuration](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

Each participant can check their primary Google Calendar or enter times by hand. Calendar access is limited to free/busy information. The browser discards the access token after the check and submits only the free windows. A calendar check is a snapshot that participants can refresh before updating their reply. The host can select **Find group times** after everyone replies.

## Rehearse the five-person outing

1. Create an **Activity & meal** outing for a Saturday with four guests. Enter an invitation note or choose **Inspire me**, then open each guest link in a separate tab.
2. Keep the S$55 budget and the 6:15 pm to 9:15 pm windows. Choose **Hands-on crafts** for one guest and **Relaxed and unhurried** for another. Leave the essential requirements unchecked for this rehearsal.
3. As host, click **Find an outing**. If a shortlist appears, vote for the craft option in each tab and publish it as host. As any participant, submit **Make dinner cheaper, but keep the activity.** Check the revised meal and estimated total.
4. Approve the revised version as the host and all four guests. The rendezvous is Dhoby Ghaut MRT Exit A.
5. In the group journey map, share a starting station from one guest tab and refresh another tab to see it. Stop sharing to remove the station from the group map.

The catalogue includes Dhoby Ghaut and Clarke Quay. The planner filters by each person's availability, budget, and essential requirements, then ranks eligible plans by group preference fit and estimated travel. It links to venue information and labels prices, walking times, and fares as estimates. Date-specific opening exceptions and session availability are not checked automatically. The revision field supports specific changes such as finding a cheaper dinner while keeping the activity. It uses rules, so it cannot interpret arbitrary requests.

When a sheltered option fits the group's limits, the review shows it alongside the NEA forecast. Use it for a new vote before confirmation. The sheltered itinerary uses Plaza Singapura's Basement 2 MRT link and venues within the mall.

Starting MRT stations and departure advice are only shared on the group map when each person opts in. The meetup view includes personal travel estimates, directions, and an MRT disruption simulation.

The station picker covers 146 MRT stations operating on 7 December 2026. Station pins use a representative public exit from the [LTA MRT Station Exit dataset](https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view), accessed on 7 December 2026 under the [Singapore Open Data Licence](https://data.gov.sg/open-data-licence). The planner estimates travel from station connections, train hops and transfer time. The dated group map can check trips with OneMap when configured.

## Chat and access

Each host or guest link gives its holder access to that role. Keep those links private. The host can open the guest links, so the app is for trusted groups. Other guests do not receive one another’s individual preference forms. Anyone with a valid link can read the latest 60 chat messages. Only the sending role can delete its messages. Chat refreshes every five seconds while open. The host and guests can use **Chat** to coordinate without copying their budget or station into the thread.

## How it works

React and TypeScript render the planner and story. A Cloudflare Worker stores meetups, replies, ballots and messages in D1. The planner filters by group constraints before ranking options. Leaflet draws the group map with an MRT graph for estimates. OneMap, LTA, NEA, Google Places and Google Calendar features depend on service availability and configuration. The Circle Line demonstration is a simulation. Venue reservations are separate.

The project began as Convinience Lah at JustBuildLah on 5 December 2026. Count Me In grew from that prototype during GenHacks. Development used Gemini, ChatGPT and Codex for coding, debugging and testing, and OpenAI image generation for the original illustrated scenes.

## Build the Worker

```sh
npm ci
npm run build:worker
```

The build outputs the client in `dist/` and the entry point at `dist/server/index.js`. Bind a Cloudflare D1 database as `DB` and apply the SQL files in `drizzle/` in order.

Set the same OneMap and LTA settings as server-side secrets for a deployed Worker. Sample departure estimates and Google Maps directions are available while services are disconnected.
