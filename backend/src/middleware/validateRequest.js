// Validates req[source] against a zod schema and replaces it with the parsed value.
//
// On failure the answer is written for people, not developers:
//   errors: ["Enter your name", "Enter a Nigerian phone number, like 0803 123 4567"]
//   fields: { "buyer.name": "Enter your name", "buyer.phone": "..." }  (so a form can mark the box)
// Our schemas give their own messages; zod's built-in ones ("Invalid input: expected string…")
// are replaced with a plain "Check the <field>".

// zod's own wording, as opposed to a message written in a schema.
const BUILT_IN = /^(Invalid|Too (small|big)|Unrecognized key|Expected|Required$)/;

// "buyer.deliveryAddress" -> "delivery address"; list indexes are skipped.
const fieldName = (path) => {
  const last = [...path].reverse().find((p) => typeof p === "string");
  return last ? last.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase() : null;
};

const plainMessage = (issue) => {
  if (!BUILT_IN.test(issue.message)) return issue.message;
  const name = fieldName(issue.path);
  return name ? `Check the ${name}` : "Something in the form isn't right. Check it and try again";
};

const describeIssues = (issues) => {
  const errors = [];
  const fields = {};
  for (const issue of issues) {
    const message = plainMessage(issue);
    if (!errors.includes(message)) errors.push(message);
    const key = issue.path.join(".");
    if (key && !(key in fields)) fields[key] = message;
  }
  return { errors, fields };
};

const validateRequest = (schema, source = "body") => {
  return (req, res, next) => {
    const result = schema.safeParse(req[source] ?? {});

    if (!result.success) {
      const { errors, fields } = describeIssues(result.error.issues);
      return res.status(400).json({ message: errors[0] ?? "Check the form and try again", errors, fields });
    }

    // Express 5 makes req.query a getter, so parsed query values go on req.validatedQuery.
    if (source === "query") req.validatedQuery = result.data;
    else req[source] = result.data;
    next();
  };
};

module.exports = validateRequest;
module.exports.describeIssues = describeIssues;
