-- Run this in the SQL Editor after creating your login (Authentication, Users, Add user).
-- 1) copies the 21 reviews from the old database, 2) makes your login an admin, 3) tests the admin side.
-- Safe to run again: nothing is added twice, and everything the test does is undone.

insert into public.reviews (created_at, name, stars, text)
select v.created_at, v.name, v.stars, v.text from (values
  (to_timestamp(1782654253102/1000.0), 'testaccount', 5, 'cool studio'),
  (to_timestamp(1782655470376/1000.0), 'Ifillsad', 5, 'PDV is da best game ever 10/10'),
  (to_timestamp(1782655509787/1000.0), 'dieter', 5, 'very good studios i like the games and the best staff is JonasX988'),
  (to_timestamp(1782655579279/1000.0), 'Error', 5, 'One of the best games, w staff active chat, w events etc. owners the best players w. I can’t think of any other studio like this.'),
  (to_timestamp(1782655668986/1000.0), 'verysgima', 5, 'W me  i am pro and very sigma unlike everyone'),
  (to_timestamp(1782657054708/1000.0), 'sushi', 5, 'i lowkey like this game and the staff team is friendly and cool'),
  (to_timestamp(1782657552100/1000.0), 'Elmo', 5, 'Idk i just got here'),
  (to_timestamp(1782657833819/1000.0), 'ikonic', 4, 'Vitea studios in general "was“ a peak studio. Now you may ask why I mentioned "was“ right ? Well, it all went downhill after a few years. Vitea studios started as one of the best Modded games studios.  Their staff was the reason why it even was peak. Let’s say Vitea needs to change its structure.'),
  (to_timestamp(1782658035742/1000.0), 'DH', 5, 'Hmmm…. It’s very nice.'),
  (to_timestamp(1782658661266/1000.0), 'kitch', 5, 'Cool server'),
  (to_timestamp(1782659124313/1000.0), 'LE_nowayletsgoo', 2, 'Decent games but too many resets'),
  (to_timestamp(1782659126443/1000.0), 'nebula', 5, 'Good game good community but its been downfalling lately. Someone needs to do something about it. One of the best and funnest games ive played in the 6 years of playing this game.'),
  (to_timestamp(1782659770474/1000.0), 'coolplayer123', 5, 'peak studio 10/10 😍😍😍'),
  (to_timestamp(1782659818235/1000.0), 'Cookie', 5, 'Pretty good game ngl it''s fun and more whit the brochachos/friend'),
  (to_timestamp(1782661337276/1000.0), 'Pathan', 5, 'Wow man it so great
I love it❤️
If i love it you should to Ok thankyou❤️😍'),
  (to_timestamp(1782674711851/1000.0), 'YukiD', 5, 'amazing communitya nd great team'),
  (to_timestamp(1782675423137/1000.0), 'ZEN', 5, 'Really love the community. It makes me feel like the people of this are trying their hardest and i love it. Keep up the good work Vitea studio'),
  (to_timestamp(1782830800200/1000.0), 'avilar', 5, 'very nice server and games'),
  (to_timestamp(1782919296336/1000.0), 'Roby', 5, 'it’s good. Lovin’ it'),
  (to_timestamp(1783249861557/1000.0), 'GooberJay_TheDev', 5, 'Peak game tbh'),
  (to_timestamp(1784740452455/1000.0), 'nebula', 5, 'tuff very very tuff. tuff people. tuff game. BUT tuffness is here')
) as v (created_at, name, stars, text)
where not exists (select 1 from public.reviews r where r.created_at = v.created_at and r.name = v.name);

-- only when there is exactly one account, so nobody else can slip in
insert into public.admins (user_id) select id from auth.users where (select count(*) from auth.users) = 1 on conflict do nothing;

do $$
declare
  me uuid; mail text; n int; got text[];
  filler text := repeat('test ', 10);
begin
  select u.id, u.email into me, mail from public.admins a join auth.users u on u.id = a.user_id limit 1;
  got := array[(select count(*) from public.reviews) || ' reviews in the database'];
  if me is null then
    got := got || case when (select count(*) from auth.users) = 0
      then 'NO LOGIN YET: open Authentication, Users, Add user, then run this again'::text
      else 'MORE THAN ONE ACCOUNT EXISTS: nobody was made admin, tell Claude'::text end;
  else
    got := got || ('Admin: ' || mail);
    begin
      perform set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon;
      insert into public.applications (role, discord, roblox, zone, hours, about, why, age_ok) values ('staff', 'rule.check', 'RuleCheck', 'UTC', 5, filler, filler, true);
      insert into public.visits (path, referrer, device, zone, fresh) values ('/', 'direct', 'mobile', 'UTC', true);
      insert into public.reports (kind, path) values ('probe', '/test');
      insert into public.reviews (name, stars, text) values ('Rule check', 5, 'Rule check');
      got := got || 'ok: visitors can apply, review and be counted'::text;
      begin
        insert into public.applications (role, discord, roblox, zone, hours, about, why, age_ok) values ('staff', 'rule.check', 'RuleCheck', 'UTC', 5, filler, filler, true);
        got := got || 'FAILED: the same person could apply twice'::text;
      exception when unique_violation then got := got || 'ok: applying twice is refused'::text; end;

      perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', gen_random_uuid(), 'email', 'stranger@example.com')::text, true); set local role authenticated;
      select count(*) into n from public.applications; got := got || (case when n = 0 then 'ok' else 'FAILED' end || ': other accounts see no applications');
      update public.settings set applications = false; get diagnostics n = row_count; got := got || (case when n = 0 then 'ok' else 'FAILED' end || ': other accounts can''t change settings');

      perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', me, 'email', mail)::text, true);
      update public.applications set status = 'accepted', note = 'x' where discord = 'rule.check'; get diagnostics n = row_count; got := got || (case when n = 1 then 'ok' else 'FAILED' end || ': you can handle applications');
      update public.partners set visible = false where id = 'axsoc';
      insert into public.events (title, starts, ends) values ('Rule check', now(), now() + interval '1 hour');
      insert into public.blocked (discord, why) values ('rule.check', 'test');
      delete from public.reviews where name = 'Rule check';
      select count(*) into n from public.audit; got := got || (case when n >= 6 then 'ok' else 'FAILED' end || ': your changes are logged');
      got := got || (case when (public.traffic(7) -> 'days' -> 6 ->> 'views')::int >= 1 then 'ok' else 'FAILED' end || ': traffic numbers work');
      begin
        delete from public.audit; got := got || 'FAILED: the change log could be deleted'::text;
      exception when insufficient_privilege then got := got || 'ok: the change log can''t be deleted'::text; end;

      perform set_config('request.jwt.claims', '{"role":"anon"}', true); set local role anon;
      begin
        insert into public.applications (role, discord, roblox, zone, hours, about, why, age_ok) values ('manager', 'rule.check', 'RuleCheck', 'UTC', 5, filler, filler, true);
        got := got || 'FAILED: a blocked person could apply'::text;
      exception when insufficient_privilege then got := got || 'ok: blocked people can''t apply'::text; end;
      select count(*) into n from public.partners where id = 'axsoc'; got := got || (case when n = 0 then 'ok' else 'FAILED' end || ': hidden items stay hidden');
      raise exception 'undo the test';
    exception when others then
      if sqlerrm <> 'undo the test' then got := got || ('FAILED: ' || sqlerrm); end if;
    end;
  end if;
  perform set_config('vs.result', array_to_string(got, chr(10)), false);
end $$;

select unnest(string_to_array(current_setting('vs.result'), chr(10))) as result;
