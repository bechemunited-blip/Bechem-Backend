/**
 * Fixed MongooseDbAdapter - Resolves race condition during concurrent service startup
 * 
 * The original moleculer-db-adapter-mongoose has a race condition in the connect() method:
 * When multiple services start simultaneously, they all try to connect and can throw
 * "MongoDB connection failed" errors even when the connection is actually established.
 * 
 * This fixed version:
 * 1. Uses a shared connection promise to prevent multiple concurrent connection attempts
 * 2. Properly awaits existing connection if one is in progress
 * 3. Re-checks connection state after waiting for pending connections
 */

"use strict";

const _ = require("lodash");
const { ServiceSchemaError, MoleculerError } = require("moleculer").Errors;
const mongoose = require("mongoose");

mongoose.set("strictQuery", true);

// Shared connection promise to prevent race conditions
let connectionPromise = null;
let isConnecting = false;

class MongooseDbAdapterFixed {
    /**
     * Creates an instance of MongooseDbAdapterFixed.
     * @param {String} uri
     * @param {Object?} opts
     */
    constructor(uri, opts) {
        this.uri = uri;
        this.opts = opts;
    }

    /**
     * Initialize adapter
     *
     * @param {ServiceBroker} broker
     * @param {Service} service
     */
    init(broker, service) {
        this.broker = broker;
        this.service = service;
        this.useNativeMongooseVirtuals = !!service.settings?.useNativeMongooseVirtuals;

        if (this.service.schema.model) {
            this.model = this.service.schema.model;
        } else if (this.service.schema.schema) {
            if (!this.service.schema.modelName) {
                throw new ServiceSchemaError("`modelName` is required when `schema` is given in schema of service!");
            }
            this.schema = this.service.schema.schema;
            this.modelName = this.service.schema.modelName;
        }

        if (!this.model && !this.schema) {
            throw new ServiceSchemaError("Missing `model` or `schema` definition in schema of service!");
        }
    }

    /**
     * Connect to database - Fixed version with race condition handling
     *
     * @returns {Promise}
     */
    async connect() {
        try {
            // If connection is already fully established, just set up the model
            if (mongoose.connection.readyState === 1) {
                this.conn = mongoose.connection;
                if (this.model) {
                    this.model = mongoose.model(this.model["modelName"], this.model["schema"]);
                } else if (this.schema) {
                    this.model = this.conn.model(this.modelName, this.schema);
                }
            } else {
                // If another service is currently connecting, wait for that connection
                if (isConnecting && connectionPromise) {
                    this.service.logger.info("Waiting for existing MongoDB connection to complete...");
                    await connectionPromise;
                }

                // Re-check state after waiting
                if (mongoose.connection.readyState !== 1) {
                    // Start connecting if we're the first
                    if (!isConnecting) {
                        isConnecting = true;
                        connectionPromise = this._establishConnection();
                    }

                    await connectionPromise;
                }

                // Now set up the model
                this.conn = mongoose.connection;
                if (this.model) {
                    // Check if model already exists to avoid OverwriteModelError
                    try {
                        this.model = mongoose.model(this.model["modelName"]);
                    } catch (e) {
                        // Model doesn't exist, create it
                        this.model = mongoose.model(this.model["modelName"], this.model["schema"]);
                    }
                } else if (this.schema) {
                    try {
                        this.model = this.conn.model(this.modelName);
                    } catch (e) {
                        this.model = this.conn.model(this.modelName, this.schema);
                    }
                }
            }
        } catch (e) {
            // Reset connection state on error so next attempt can try again
            isConnecting = false;
            connectionPromise = null;

            throw new MoleculerError(
                `MongoDB connection failed. Status is "${mongoose.connection.states[mongoose.connection.readyState]
                }". Error: ${e.message}`
            );
        }

        this.db = this.conn.db;

        if (!this.db) {
            throw new MoleculerError("MongoDB connection failed to get DB object");
        }

        this.service.logger.info("MongoDB adapter has connected successfully.");

        // Set up connection event listeners (only once per connection)
        if (!this.conn._moleculerListenersAttached) {
            this.conn._moleculerListenersAttached = true;
            this.conn.on("disconnected", () => this.service.logger.warn("Mongoose adapter has disconnected."));
            this.conn.on("error", err => this.service.logger.error("MongoDB error.", err));
            this.conn.on("reconnected", () => this.service.logger.info("Mongoose adapter has reconnected."));
        }
    }

    /**
     * Establish the actual MongoDB connection
     * @private
     */
    async _establishConnection() {
        try {
            await mongoose.connect(this.uri, this.opts);
            await mongoose.connection.asPromise();
            return mongoose.connection;
        } finally {
            isConnecting = false;
        }
    }

    /**
     * Disconnect from database
     *
     * @returns {Promise}
     */
    async disconnect() {
        if (typeof this.db?.close === "function") {
            await this.db.close();
        } else if (typeof this.conn?.close === "function") {
            await this.conn.close();
        } else {
            await mongoose.connection.close();
        }

        // Reset shared state
        connectionPromise = null;
        isConnecting = false;
    }

    /**
     * Find all entities by filters.
     */
    find(filters) {
        return this.createCursor(filters).exec();
    }

    /**
     * Find an entity by query
     */
    findOne(query) {
        return this.model.findOne(query).exec();
    }

    /**
     * Find an entities by ID
     */
    findById(_id) {
        return this.model.findById(_id).exec();
    }

    /**
     * Find any entities by IDs
     */
    findByIds(idList) {
        return this.model.find({
            _id: {
                $in: idList
            }
        }).exec();
    }

    /**
     * Get count of filtered entities
     */
    count(filters = {}) {
        return this.createCursor(filters).countDocuments().exec();
    }

    /**
     * Insert an entity
     */
    insert(entity) {
        const item = new this.model(entity);
        return item.save();
    }

    /**
     * Insert many entities
     */
    insertMany(entities) {
        return this.model.create(entities);
    }

    /**
     * Update many entities by `query` and `update`
     */
    updateMany(query, update) {
        return this.model.updateMany(query, update).then(res => {
            return res.modifiedCount;
        });
    }

    /**
     * Update an entity by ID and `update`
     */
    updateById(_id, update) {
        return this.model.findByIdAndUpdate(_id, update, { "new": true });
    }

    /**
     * Remove entities which are matched by `query`
     */
    removeMany(query) {
        return this.model.deleteMany(query).then(res => {
            return res.deletedCount;
        });
    }

    /**
     * Remove an entity by ID
     */
    removeById(_id) {
        return this.model.findByIdAndDelete(_id);
    }

    /**
     * Clear all entities from collection
     */
    clear() {
        return this.model.deleteMany({}).then(res => res.deletedCount);
    }

    /**
     * Return proper query to populate virtuals depending on service populate params
     */
    getNativeVirtualPopulateQuery(ctx, params) {
        const fieldsToPopulate = params?.populate || [];

        if (fieldsToPopulate.length === 0) return [];

        const virtualFields = Object.entries(this.model?.schema?.virtuals || {})
            .reduce((acc, [path, virtual]) => {
                const hasRef = !!(virtual.options?.ref || virtual.options?.refPath);
                const hasMatch = !!virtual.options?.match;
                if (hasRef) acc[path] = hasMatch;
                return acc;
            }, {});
        const virtualsToPopulate = _.intersection(fieldsToPopulate, Object.keys(virtualFields));

        if (virtualsToPopulate.length === 0) return [];

        const getPathOptions = (path) =>
            _.get(ctx, `service.settings.virtuals.${path}.options`, { skipInvalidIds: true, lean: true });

        const getPathTransform = (path) =>
            _.get(ctx, `service.settings.virtuals.${path}.transform`, (doc) => doc._id);

        const getPathSelect = (path) =>
            _.get(ctx, `service.settings.virtuals.${path}.select`, _.get(virtualFields, path) ? undefined : "_id");

        return virtualsToPopulate.map((path) => ({
            path,
            select: getPathSelect(path),
            options: getPathOptions(path),
            transform: getPathTransform(path)
        }));
    }

    /**
     * Replace virtuals that would trigger subqueries by the localField
     */
    mapVirtualsToLocalFields(ctx, json) {
        Object.entries(this.model?.schema?.virtuals || {})
            .forEach(([path, virtual]) => {
                const localField = virtual.options?.localField;
                if (localField) json[path] = json[localField];
            });
    }

    /**
     * Convert DB entity to JSON object
     */
    entityToObject(entity, ctx, params) {
        const populate = this.useNativeMongooseVirtuals ? this.getNativeVirtualPopulateQuery(ctx, params) : [];

        return Promise.resolve(populate.length > 0 ? entity.populate(populate) : entity)
            .then(entity => {
                const json = entity.toJSON();

                if (entity._id && entity._id.toHexString) {
                    json._id = entity._id.toHexString();
                } else if (entity._id && entity._id.toString) {
                    json._id = entity._id.toString();
                }

                if (!this.useNativeMongooseVirtuals) {
                    this.mapVirtualsToLocalFields(ctx, json);
                }

                return json;
            });
    }

    /**
     * Create a filtered query
     */
    createCursor(params) {
        if (params) {
            const q = this.model.find(params.query);

            // Search
            if (_.isString(params.search) && params.search !== "") {
                if (params.searchFields && params.searchFields.length > 0) {
                    const searchQuery = {
                        $or: params.searchFields.map(f => (
                            {
                                [f]: new RegExp(_.escapeRegExp(params.search), "i")
                            }
                        ))
                    };
                    const query = q.getQuery();
                    if (query.$or) {
                        if (!Array.isArray(query.$and)) query.$and = [];
                        query.$and.push(
                            _.pick(query, "$or"),
                            searchQuery
                        );
                        q.setQuery(_.omit(query, "$or"));
                    } else {
                        q.find(searchQuery);
                    }
                } else {
                    // Full-text search
                    q.find({
                        $text: {
                            $search: params.search
                        }
                    });
                    q._fields = {
                        _score: {
                            $meta: "textScore"
                        }
                    };
                    q.sort({
                        _score: {
                            $meta: "textScore"
                        }
                    });
                }
            }

            // Sort
            if (_.isString(params.sort))
                q.sort(params.sort.replace(/,/, " "));
            else if (Array.isArray(params.sort))
                q.sort(params.sort.join(" "));

            // Offset
            if (_.isNumber(params.offset) && params.offset > 0)
                q.skip(params.offset);

            // Limit
            if (_.isNumber(params.limit) && params.limit > 0)
                q.limit(params.limit);

            return q;
        }
        return this.model.find();
    }

    /**
     * Transforms 'idField' into MongoDB's '_id'
     */
    beforeSaveTransformID(entity, idField) {
        let newEntity = _.cloneDeep(entity);

        if (idField !== "_id" && entity[idField] !== undefined) {
            newEntity._id = this.stringToObjectID(newEntity[idField]);
            delete newEntity[idField];
        }

        return newEntity;
    }

    /**
     * Transforms MongoDB's '_id' into user defined 'idField'
     */
    afterRetrieveTransformID(entity, idField) {
        if (idField !== "_id") {
            entity[idField] = this.objectIDToString(entity["_id"]);
            delete entity._id;
        }
        return entity;
    }

    /**
     * Convert hex string to ObjectID
     */
    stringToObjectID(id) {
        if (typeof id == "string" && mongoose.Types.ObjectId.isValid(id))
            return new mongoose.Schema.Types.ObjectId(id);
        return id;
    }

    /**
     * Convert ObjectID to hex string
     */
    objectIDToString(id) {
        if (id && id.toString)
            return id.toString();
        return id;
    }
}

module.exports = MongooseDbAdapterFixed;
