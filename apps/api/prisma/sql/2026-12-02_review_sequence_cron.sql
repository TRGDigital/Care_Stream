-- Review sequence (services/reviews/sequence.ts): daily at 09:30 UTC, up to 25 emails per run.
-- Only sends while REVIEW_SEQUENCE_LIVE=1 on the API. Safe to run more than once.
select cron.unschedule('cs-review-sequence') where exists (select 1 from cron.job where jobname = 'cs-review-sequence');
select cron.schedule('cs-review-sequence', '30 9 * * *', $$select public.carestream_cron('review-sequence')$$);
