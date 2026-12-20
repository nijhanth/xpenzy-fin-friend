update public.subscription_features set availability='available' where feature_key='recurring-transactions';
insert into public.subscription_features (feature_key,name,description,category,availability,sort_order) values
('split-bills','Split bills','Split a bill and add your share.','Automation','available',140),
('backup-restore','Backup & restore','Download and restore your data.','Data','available',141),
('google-drive-backup','Google Drive backup','Backup to Google Drive.','Data','available',142),
('offline-mode','Offline mode','Use Xpenzy without internet.','Core','available',143),
('push-notifications','Push notifications','Reminders on your phone.','Core','available',144)
on conflict (feature_key) do update set availability='available';
insert into public.subscription_plan_features (plan,feature_key,is_included,is_enabled,counting_method,monthly_limit,record_limit,is_unlimited)
select p.plan,f.key,true,true,'none',null,null,true from (values('free'),('standard'),('premium')) p(plan)
cross join (values('split-bills'),('backup-restore'),('google-drive-backup'),('offline-mode'),('push-notifications')) f(key)
on conflict (plan,feature_key) do nothing;
