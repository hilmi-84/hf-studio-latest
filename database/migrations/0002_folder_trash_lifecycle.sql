ALTER TABLE `folders` ADD `is_trashed` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `folders` ADD `trashed_at` integer;--> statement-breakpoint
CREATE INDEX `folders_is_trashed_idx` ON `folders` (`is_trashed`);--> statement-breakpoint
CREATE INDEX `folders_user_trashed_idx` ON `folders` (`user_id`,`is_trashed`);