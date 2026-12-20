BEGIN;
-- Instalment months are now all the same whole amount: the balance over the months is rounded to the
-- nearest unit (an exact half goes down), and the markup takes the difference. So the stored markup may
-- differ from the flat formula by less than one unit per month; it no longer has to equal it exactly.
ALTER TABLE order_payment_terms DROP CONSTRAINT installment_quote_consistency;
ALTER TABLE order_payment_terms ADD CONSTRAINT installment_quote_consistency CHECK(
 (cost_uzs IS NULL AND financed_principal_uzs IS NULL AND markup_uzs IS NULL AND term_months IS NULL AND minimum_initial_bps IS NULL AND monthly_markup_bps IS NULL)
 OR
 (payment_type='cash' AND cost_uzs IS NOT NULL AND cost_uzs>0 AND financed_principal_uzs IS NULL AND markup_uzs IS NULL AND term_months IS NULL AND minimum_initial_bps IS NULL AND monthly_markup_bps IS NULL)
 OR
 (payment_type='installment' AND cost_uzs IS NOT NULL AND financed_principal_uzs IS NOT NULL AND markup_uzs IS NOT NULL AND term_months IS NOT NULL AND minimum_initial_bps IS NOT NULL AND monthly_markup_bps IS NOT NULL
 AND cost_uzs>0 AND financed_principal_uzs>0 AND markup_uzs>=0 AND term_months BETWEEN 1 AND 60 AND minimum_initial_bps BETWEEN 1 AND 9999 AND monthly_markup_bps BETWEEN 0 AND 10000
 AND financed_principal_uzs=cost_uzs-initial_due_uzs
 AND abs(markup_uzs-round(financed_principal_uzs::numeric*monthly_markup_bps*term_months/10000))<term_months
 AND agreed_total_uzs=cost_uzs+markup_uzs)
);
COMMIT;
