# Assumptions, Design, Specs, etc.

 0. Use the Github Speckit workflow to run all of the lifecycle phases and ask any questions to me to resolve any clarifications and note down assumptions, create smaller/modular functional specs and maintin a TODO list, from this list you need to also extract the assumptions, design, specs, plan, testing , performance etc.

 1. Currency can be configurable but no conversions supported at this time.

 2. Accounting Period close on 1st of the next month by default and can be kept configurable.

 3. The tool I am building 'Invoicing Engine' will be accepting a project details to initialize the contract and then it will accept incoming usage log / data later as they come on each project, as the day changes the system will create invoice to be billed for client and on getting a payment system will create journal entries and when we select an option to post to journals.

 4. The invoicing engine will not deviate from the base requirements mentioned in fixure.json rules section for any functional specs that will be made.

 5. This engine needs to be developed in a way that can be later used as a core processing engine loaded up in some platform, currently platform is not part of the scope for now and will be created at some later stage.

 6. The invoicing engine currently assumes that data that is provided will always be correct and user will ensure that the data will no longer needs to be corrected once entered into the system except the voided invoices ask that will be allowed.

 7. The invoicing engine will use the set of unit tests and typescript only and no UI components to be built at this point.

 8. Similar to fixure.json create and maintain a pool of test cases for a good coverage of the functional testing for the invoicing engine scenario testing other than the unit testing.

 9. Ensure that the invoicing engine api calls should be completed for input of client data under 200 ms with p99.

 10. For the data storage only use the in memory datastore and no actual database.

 11. When the invoicing engine re-starts then the system state get's to reset and all of the data can be lost for this implementation.

 12. The output of the invoicing engine is going to be the actual generated invoices and journals based on the input usage data and projects, labour, expense, chart of accounts etc. as mentioned in fixture.json

 13. The input of the invoicing engine is going to be the date for which the engine can be ran up to so that the invoices / journals can be generated and another option to close the month of the closing day is reached.


# Logging My Project Activities and AI Prompts / File Edits for later review
 Create a AI_LOG.md for all the AI related activities that is done for this project and record its summary separately along with the timestamps, also create a separate entries in that log to mention the manual edits and user prompts to record that.
 