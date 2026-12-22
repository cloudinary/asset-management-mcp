---
name: usage-report
description: Builds a short Cloudinary account usage report with the plan name, credits, storage, bandwidth, transformations and objects, each with its limit and percent used, plus an optional chart. Use when the user asks about Cloudinary usage, quota, credits left, storage or bandwidth used, how close the account is to its limits, or wants a usage summary or usage chart for the current period or a past date.
license: MIT
metadata:
  author: Cloudinary
  version: "1.0"
---

# Cloudinary usage report

This skill only reads account usage. It changes nothing in the account.

## Workflow

1. Pick the date. If the user names a past day (including "yesterday" or "last Monday"), convert it to YYYY-MM-DD and call get-usage-details with `date` set to that day. Otherwise call get-usage-details with no arguments for current usage. One call is enough. If the user asks about a future date, explain that only current or past usage is available and report current usage.
2. From the response, read `plan`, `last_updated`, `credits`, `storage`, `bandwidth`, `transformations` and `objects`. Each of the last five can carry `usage`, `limit` and `used_percent`. On credit-based plans a metric can also carry `credits_usage`, the credits that metric used.
3. Present a short report:
   - One line with the plan name and the `last_updated` date, so the user knows how fresh the figures are.
   - A table with the columns Metric, Used, Limit and Percent used, one row each for credits, storage, bandwidth, transformations and objects. If any row has `credits_usage`, add a Credits used column.
   - Storage and bandwidth are in bytes. Show them in readable units (MB, GB, TB). Show counts with thousands separators and percentages to one decimal place.
   - Take the percentage from `used_percent`, which is already a percentage. If it is missing but usage and limit are both present, compute usage divided by limit, times 100. If there is no limit, write "No separate limit" and leave the percentage blank. Credit-based plans often have a limit on credits only.
   - Note any metric at 80 percent or more, as a plain fact.
4. Only if the user asks for a chart, use code to draw a horizontal bar chart of percent used per metric, with a line at 100 percent and the plan and date in the title. Plot only metrics that have a percentage. If no metric has a percentage, or charting is not available, say so and give the table only.
5. End with one or two sentences that name the highest usage and the date of the data.

## Scope

- Report the numbers only. Plan, upgrade and add-on recommendations, ways to cut usage, cost estimates and forecasts are outside this skill.
- The figures cover the whole account, not one user. Say so if the user asks about their own usage.
- Show other fields (impressions, seconds_delivered, requests, resources, derived_resources, media_limits) only when the user asks for them.
- If the user then asks to change something in the account, confirm the exact change before calling any tool that writes, and summarize what changed afterward.

## Empty results and errors

- If the call returns an error, say in one sentence what failed, quoting the error message, and suggest checking that the Cloudinary connection is signed in with permission to view account usage. Report only figures the tool returned; when the call fails, give no figures.
- If a past date returns no data, say so and offer the current usage instead.
- If a metric is missing from the response, leave it out of the table and mention that in one line.
