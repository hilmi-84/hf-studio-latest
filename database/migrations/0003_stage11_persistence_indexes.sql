CREATE INDEX `assets_storage_path_idx` ON `assets` (`storage_path`);--> statement-breakpoint
CREATE INDEX `documents_user_trashed_folder_idx` ON `documents` (`user_id`,`is_trashed`,`folder_id`);--> statement-breakpoint
CREATE INDEX `documents_user_trashed_opened_idx` ON `documents` (`user_id`,`is_trashed`,`last_opened_at`);