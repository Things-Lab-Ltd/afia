-- Word-level typo matching for search. Trigram similarity alone can't tell "chiar" (chair) from "charger".
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;

-- Scores 0..1: the average, over the query's words, of the best match among the target's words.
-- exact word = 1, prefix ("cha" -> "chair") = 0.9, one or two typos ("chiar", "cemnt") = 0.7.
CREATE OR REPLACE FUNCTION afia_text_score(query text, target text)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  WITH q AS (
    SELECT DISTINCT w FROM unnest(regexp_split_to_array(lower(query), '[^[:alnum:]]+')) AS w WHERE w <> ''
  ),
  t AS (
    SELECT w FROM unnest(regexp_split_to_array(lower(target), '[^[:alnum:]]+')) AS w WHERE w <> ''
  ),
  scored AS (
    SELECT q.w, COALESCE(MAX(
      CASE
        WHEN t.w = q.w THEN 1.0
        WHEN length(q.w) >= 3 AND left(t.w, length(q.w)) = q.w THEN 0.9
        WHEN length(q.w) >= 4
             AND abs(length(t.w) - length(q.w)) <= 1
             AND (
               levenshtein(t.w, q.w) <= 1
               -- Two edits only for longer words that start with the same letter, so "ofice" isn't "rice".
               OR (length(q.w) >= 5 AND left(t.w, 1) = left(q.w, 1) AND levenshtein(t.w, q.w) <= 2)
             ) THEN 0.7
        ELSE 0
      END), 0) AS s
    FROM q LEFT JOIN t ON true
    GROUP BY q.w
  )
  SELECT COALESCE(AVG(s), 0) FROM scored
$$;
