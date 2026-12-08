In the anemic version, Quote was just pblic setters. The rule lived in Quoterequestvalidator, which only the POST endpoint called, any other code could skip them: `quote.Text = ""` compiled and saved.

Now the rules live inside Quote. The only way to create one is Quote.Create,
which checks text (1-1000 chars) and author (1-200) and returns an error instead
of a bad object. Setters are private, so Text can never change after creation,
and CreatedAt must be passed in, so it can't silently become 0001-01-01.
Delete() only sets a flag, and a query filter hides deleted quotes from every
query. The validator became unnecessary, so I removed it.

Here's where the anemic version would have bitten us. Imagine someone later adds a feature to import quotes from a CSV file. They write `new Quote { Author = row[0], Text = row[1] }` and forget to call the validator,which is easy to do. Now an empty author or a 5000-character quote lands in the database, and every screen that shows quotes breaks.

With the rich model, that mistake can't happen. That line won't even compile, so the import has to go through Quote.Create and follow the same rules as everything else.