-- Чтобы когда-нибудь пересчитать турнир: задним числом этого не узнать
ALTER TABLE tournaments ADD COLUMN seed INTEGER;
ALTER TABLE tournaments ADD COLUMN roster TEXT;
